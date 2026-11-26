// cdc_host.h -- the non-RT thread that owns PMOR's CDC port and runs max/pmor_host.h's Client over it.
//   port: explicit path (tests, pty) or auto = findPmorPorts() (USB VID cafe only). Opened O_NONBLOCK|O_NOCTTY, raw termios, DTR asserted, flock(LOCK_EX|LOCK_NB) = single owner.
//   Client: HELLO STUDIO -> schema/params/seq/manifest -> READY. PING <= 1.5 s idle (Client.tick; device drops to STANDALONE after 5 s of silence).
//   Resync: read EIO/EOF/ENODEV, vanished path, Client link-lost, or STATUS mode != the mode we asked for (device fell back to STANDALONE) -> close/re-HELLO, full resync from PMOR.
//   The host never pushes remembered state back. Everything touching Client runs on this thread; other threads post closures through post().
#pragma once
#ifndef _GNU_SOURCE
#define _GNU_SOURCE 1
#endif
#include <errno.h>
#include <fcntl.h>
#include <poll.h>
#include <string.h>
#include <sys/eventfd.h>
#include <sys/file.h>
#include <sys/ioctl.h>
#include <sys/stat.h>
#include <termios.h>
#include <unistd.h>
#include <atomic>
#include <chrono>
#include <deque>
#include <functional>
#include <mutex>
#include <string>
#include <thread>
#include "pmor_host.h"
#include "findport_linux.h"

namespace neptr {

class CdcHost {
public:
    std::string port = "auto";            // "auto" or a device path
    std::string root;                     // fake /sys,/dev prefix for tests
    std::string mode = "STUDIO";          // HELLO mode
    std::function<void(const std::string&)> log;                 // CDC-level events (port open/close/busy); Client events go through client().onInfo
    std::atomic<int>      state {0};                              // pmorhost::Client::State, mirrored for other threads
    std::atomic<bool>     portOpen {false};
    std::atomic<uint32_t> opens {0}, closes {0}, resyncs {0}, busyRefusals {0}, pingsSent {0};
    std::atomic<bool>     dtrOk {false};
    std::string portPath() { std::lock_guard<std::mutex> l(m_); return path_; }

    pmorhost::Client& client() { return c_; }                     // set callbacks BEFORE start()

    void start() {
        if (run_.exchange(true)) return;
        wake_ = eventfd(0, EFD_NONBLOCK | EFD_CLOEXEC);          // post() wakes the poll at once (a JOIN must leave within ~1 ms of the 16th, not up to a 10 ms poll slice later)
        auto prevStatus = c_.onStatus;
        c_.onStatus = [this, prevStatus](const std::map<std::string, std::string>& m) {
            auto it = m.find("mode");
            if (it != m.end() && c_.state() == pmorhost::Client::READY && it->second != mode) {     // PMOR fell back to STANDALONE behind our back: full resync
                say_("device reports mode=" + it->second + ", expected " + mode + ": re-HELLO"); resyncs++; c_.connect(mode);
            }
            if (prevStatus) prevStatus(m);
        };
        auto prevSend = c_.send;
        c_.send = [this, prevSend](const std::string& s) { out_.append(s); if (s.find(" PING") != std::string::npos) pingsSent++; if (prevSend) prevSend(s); };
        th_ = std::thread([this]() { loop_(); });
    }
    void stop() {
        if (!run_.exchange(false)) return;
        if (th_.joinable()) th_.join();
        closePort_(false);
        if (wake_ >= 0) { ::close(wake_); wake_ = -1; }
    }
    ~CdcHost() { stop(); }

    void post(std::function<void(pmorhost::Client&)> f) { { std::lock_guard<std::mutex> l(m_); cmds_.push_back(std::move(f)); } kick_(); }
    void setTempo(double bpm) { post([bpm](pmorhost::Client& c) { c.setTempo(bpm); }); }       // TEMPO <bpm_milli> (resent by the Client after every resync)
    void join(int spp16)      { post([spp16](pmorhost::Client& c) { c.join(spp16); }); }       // JOIN at a 16th boundary of the host transport
    void joinPrep()           { post([](pmorhost::Client& c) { c.joinPrep(); }); }
    void setParam(uint16_t id, float v) { post([id, v](pmorhost::Client& c) { c.setParam(id, v); }); }

private:
    void kick_() { const int w = wake_; if (w >= 0) { uint64_t one = 1; if (::write(w, &one, sizeof one) < 0) { /* full counter or closing: the 10 ms poll slice still picks the command up */ } } }
    void say_(const std::string& s) { if (log) log(s); }
    static uint32_t nowMs_() { return (uint32_t)std::chrono::duration_cast<std::chrono::milliseconds>(std::chrono::steady_clock::now().time_since_epoch()).count(); }

    bool resolve_(std::string& p) {
        if (port != "auto") { p = port; struct stat st; return stat(p.c_str(), &st) == 0; }
        auto v = findPmorPorts(root); if (v.empty()) return false; p = v[0].path; return true;
    }
    void openPort_(const std::string& p) {
        int fd = ::open(p.c_str(), O_RDWR | O_NOCTTY | O_NONBLOCK);
        if (fd < 0) { say_("open " + p + ": " + strerror(errno)); return; }
        if (flock(fd, LOCK_EX | LOCK_NB) != 0) { busyRefusals++; say_("port " + p + " is owned by another process (flock): not opening"); ::close(fd); return; }
        struct termios t;
        if (tcgetattr(fd, &t) == 0) { cfmakeraw(&t); t.c_cc[VMIN] = 0; t.c_cc[VTIME] = 0; tcsetattr(fd, TCSANOW, &t); tcflush(fd, TCIOFLUSH); }
        int dtr = TIOCM_DTR | TIOCM_RTS;
        dtrOk = ioctl(fd, TIOCMBIS, &dtr) == 0;                       // pty slaves refuse modem-line ioctls: harmless there; on a real CDC port this asserts DTR (the device waits for it)
        if (!dtrOk) say_(std::string("DTR ioctl: ") + strerror(errno) + " (ok on a pty; on a real port the open itself raised DTR)");
        fd_ = fd; { std::lock_guard<std::mutex> l(m_); path_ = p; } portOpen = true; opens++; out_.clear();
        say_("opened " + p);
        c_.autoReconnect = true; c_.connect(mode);
    }
    void closePort_(bool notify) {
        if (fd_ >= 0) { flock(fd_, LOCK_UN); ::close(fd_); fd_ = -1; closes++; portOpen = false; say_("closed port"); }
        if (notify) { c_.portClosed(); }
        out_.clear();
    }
    bool flush_() {
        while (!out_.empty()) {
            ssize_t n = ::write(fd_, out_.data(), out_.size());
            if (n > 0) { out_.erase(0, (size_t)n); continue; }
            if (n < 0 && (errno == EAGAIN || errno == EWOULDBLOCK)) return true;
            if (n < 0 && errno == EINTR) continue;
            return false;
        }
        return true;
    }
    void loop_() {
        uint32_t last = nowMs_(), lastScan = 0; char buf[4096];
        while (run_) {
            if (fd_ < 0) {
                std::string p; uint32_t t = nowMs_();
                if (t - lastScan >= 250 || lastScan == 0) { lastScan = t; if (resolve_(p)) openPort_(p); }
                if (fd_ < 0) { drainCmds_(); c_.tick(nowMs_() - last); last = nowMs_(); state = c_.state(); usleep(20000); continue; }
                last = nowMs_();
            }
            struct pollfd pfs[2] = { { fd_, (short)(POLLIN | (out_.empty() ? 0 : POLLOUT)), 0 }, { wake_, POLLIN, 0 } };
            struct pollfd& pf = pfs[0];
            int r = ::poll(pfs, wake_ >= 0 ? 2 : 1, 10);
            if (r > 0 && wake_ >= 0 && (pfs[1].revents & POLLIN)) { uint64_t x; if (::read(wake_, &x, sizeof x) < 0) { /* nothing */ } }
            bool dead = false; const char* why = "";
            if (r > 0) {
                if (pf.revents & POLLIN) {
                    for (;;) {
                        ssize_t n = ::read(fd_, buf, sizeof buf);
                        if (n > 0) {
                            const bool nohello = memmem(buf, (size_t)n, " nohello", 8) != nullptr;          // current firmware answers every command with `ERR <cmd> nohello` once it is back in STANDALONE (it no longer answers STATUS)
                            c_.feed(buf, (size_t)n);
                            uint32_t tn = nowMs_();
                            if (nohello && c_.state() == pmorhost::Client::READY && tn - lastNoHello_ > 1000) { lastNoHello_ = tn; say_("device answered nohello (fell back to STANDALONE): re-HELLO"); resyncs++; c_.connect(mode); }
                            continue;
                        }
                        if (n == 0) break;                              // raw termios VMIN=0/VTIME=0: read returns 0 when nothing is pending (not EOF); a vanished device shows as POLLHUP/POLLERR/EIO
                        if (errno == EAGAIN || errno == EWOULDBLOCK || errno == EINTR) break;
                        dead = true; why = strerror(errno); break;                                    // 0 or EIO/ENODEV: the device is gone
                    }
                }
                if (pf.revents & (POLLERR | POLLNVAL)) { dead = true; why = "POLLERR/NVAL"; }
                if ((pf.revents & POLLHUP) && !(pf.revents & POLLIN)) { dead = true; why = "POLLHUP"; }
            }
            drainCmds_();
            uint32_t t = nowMs_(); c_.tick(t - last); last = t; state = c_.state();
            if (!dead && !flush_()) { dead = true; why = strerror(errno); }
            if (!dead && port != "auto") { struct stat st; if (stat(portPath().c_str(), &st) != 0) dead = true; }
            if (dead) { say_(std::string("port lost: ") + why); closePort_(true); state = c_.state(); lastScan = nowMs_(); }
        }
        if (fd_ >= 0 && c_.state() == pmorhost::Client::READY) { c_.bye(); flush_(); usleep(60000); }     // orderly stop: PMOR returns to STANDALONE and unmutes
    }
    void drainCmds_() {
        std::deque<std::function<void(pmorhost::Client&)>> q; { std::lock_guard<std::mutex> l(m_); q.swap(cmds_); }
        for (auto& f : q) f(c_);
        if (!q.empty() && fd_ >= 0) flush_();
    }
    pmorhost::Client c_;
    std::string out_, path_;
    int fd_ = -1, wake_ = -1; uint32_t lastNoHello_ = 0;
    std::atomic<bool> run_ {false};
    std::thread th_;
    std::mutex m_;
    std::deque<std::function<void(pmorhost::Client&)>> cmds_;
};

}  // namespace neptr
