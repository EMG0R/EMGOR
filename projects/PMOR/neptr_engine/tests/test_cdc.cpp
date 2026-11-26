// test_cdc.cpp -- phase 2 gate: CdcHost + Client + EngineCore against the simulated PMOR (pmor_sim_pty) over a pty. No real serial device is opened:
// the "USB tree" is a fake sysfs/dev root made of symlinks, and the only tty that exists is a pty slave.
// usage: test_cdc /path/to/pmor_sim_pty
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <fcntl.h>
#include <signal.h>
#include <sys/file.h>
#include <sys/stat.h>
#include <sys/wait.h>
#include <unistd.h>
#include <chrono>
#include <string>
#include <thread>
#include "engine_core.h"
#include "cdc_host.h"
#include "slotwire.h"
#include <strings.h>
#include <math.h>

using namespace neptr;
static int g_pass = 0, g_fail = 0;
#define EXPECT(c, ...) do { if (c) g_pass++; else { g_fail++; printf("  FAIL line %d: ", __LINE__); printf(__VA_ARGS__); printf("\n"); fflush(stdout); } } while (0)
static std::string R;
static EngineCore core;
static uint32_t nowMs() { return (uint32_t)std::chrono::duration_cast<std::chrono::milliseconds>(std::chrono::steady_clock::now().time_since_epoch()).count(); }
static bool waitFor(std::function<bool()> p, int ms) { uint32_t t0 = nowMs(); float L[BLOCK], Rr[BLOCK]; while (nowMs() - t0 < (uint32_t)ms) { core.renderBlock(L, Rr, BLOCK); if (p()) return true; usleep(1333); } core.renderBlock(L, Rr, BLOCK); return p(); }
static void sleepRender(int ms) { waitFor([] { return false; }, ms); }
static void sh(const std::string& c) { if (system(c.c_str()) != 0) { /* best effort */ } }

// ---- the sim child
static pid_t simPid; static FILE *simIn, *simOut;
static std::string simLine(const char* prefix) { char b[512]; while (fgets(b, sizeof b, simOut)) { if (!strncmp(b, prefix, strlen(prefix))) { std::string s = b; while (!s.empty() && s.back() == '\n') s.pop_back(); return s; } } return ""; }
static void simCmd(const std::string& c) { fprintf(simIn, "%s\n", c.c_str()); fflush(simIn); }
static std::string simQ() { simCmd("q"); return simLine("Q "); }
static std::string field(const std::string& l, const char* k) { size_t p = l.find(std::string(" ") + k + "="); if (p == std::string::npos) return ""; p += strlen(k) + 2; return l.substr(p, l.find(' ', p) - p); }
static void startSim(const char* bin) {
    int a[2], b[2]; if (pipe(a) || pipe(b)) { perror("pipe"); exit(1); }
    simPid = fork(); if (!simPid) { dup2(a[0], 0); dup2(b[1], 1); close(a[1]); close(b[0]); execl(bin, bin, (char*)nullptr); _exit(127); }
    close(a[0]); close(b[1]); simIn = fdopen(a[1], "w"); simOut = fdopen(b[0], "r");
}
// ---- fake USB tree
static void mkTree(const std::string& pts) {
    sh("mkdir -p " + R + "/sys/devices/usb1/1-1/1-1:1.0 " + R + "/sys/devices/usb1/1-2/1-2:1.0 " + R + "/sys/class/tty/ttyACM9 " + R + "/sys/class/tty/ttyACM3 " + R + "/dev/serial/by-id");
    sh("echo cafe > " + R + "/sys/devices/usb1/1-1/idVendor; echo 0042 > " + R + "/sys/devices/usb1/1-1/idProduct; echo 16c0 > " + R + "/sys/devices/usb1/1-2/idVendor");
    sh("ln -sfn " + R + "/sys/devices/usb1/1-1/1-1:1.0 " + R + "/sys/class/tty/ttyACM9/device; ln -sfn " + R + "/sys/devices/usb1/1-2/1-2:1.0 " + R + "/sys/class/tty/ttyACM3/device");
    sh("ln -sfn " + pts + " " + R + "/dev/ttyACM9; ln -sfn ../../ttyACM9 " + R + "/dev/serial/by-id/usb-PMOR_sim-if00");
    sh("ln -sfn " + R + "/dev/NOSUCH_TEENSY " + R + "/dev/ttyACM3; ln -sfn ../../ttyACM3 " + R + "/dev/serial/by-id/usb-Teensyduino_x-if00");      // decoy: a dangling link; opening it would fail loudly
}
static void rmTree() { sh("rm -rf " + R + "/sys/class/tty/ttyACM9 " + R + "/dev/ttyACM9 " + R + "/dev/serial/by-id/usb-PMOR_sim-if00"); }

int main(int argc, char** argv) {
    if (argc < 2) { fprintf(stderr, "usage: test_cdc PMOR_SIM_PTY\n"); return 2; }
    char tmpl[] = "/tmp/neptr_cdc_XXXXXX"; if (!mkdtemp(tmpl)) { perror("mkdtemp"); return 2; } R = tmpl;
    core.boot(true);
    startSim(argv[1]); std::string pty = simLine("PTY ").substr(4);
    printf("[sim on %s, fake root %s]\n", pty.c_str(), R.c_str());

    printf("[finder: VID cafe only, by-id preferred]\n");
    mkTree(pty);
    { auto v = findPmorPorts(R); EXPECT(v.size() == 1 && v[0].tty == "ttyACM9" && v[0].path == R + "/dev/serial/by-id/usb-PMOR_sim-if00" && v[0].vid == "cafe", "one port, by-id path (%zu: %s)", v.size(), v.empty() ? "-" : v[0].path.c_str());
      sh("echo CAFE > " + R + "/sys/devices/usb1/1-1/idVendor"); EXPECT(findPmorPorts(R).size() == 1, "vendor id compare is case-insensitive"); sh("echo cafe > " + R + "/sys/devices/usb1/1-1/idVendor");
      sh("echo 16c0 > " + R + "/sys/devices/usb1/1-1/idVendor"); EXPECT(findPmorPorts(R).empty(), "a 16c0 (Teensy) device is never returned"); sh("echo cafe > " + R + "/sys/devices/usb1/1-1/idVendor"); }

    static CdcHost host; host.port = "auto"; host.root = R; auto& c = host.client();
    static SlotWire slotsync(c, core, R + "/cache");
    static int setParamFrames = 0, synced = 0, joinOk = 0, joinErr = 0; static std::string joinCode, joinTick; static std::vector<std::string> infos, cdclog;
    c.send = [](const std::string& s) { if (s.find(" SET_PARAM ") != std::string::npos) setParamFrames++; };
    c.onInfo = [](const std::string& s) { infos.push_back(s); };
    c.onSynced = []() { synced++; };
    c.onJoin = [](bool ok, int, const std::string& code) { if (ok) { joinOk++; joinTick = code; } else { joinErr++; joinCode = code; } };
    host.log = [](const std::string& s) { cdclog.push_back(s); };
    const uint16_t VOL = pmorParamId(PD_SYNTH, 257);

    printf("[connect: HELLO STUDIO -> schema/params/seq/manifest -> READY]\n");
    host.start();
    EXPECT(waitFor([&] { return host.state == pmorhost::Client::READY && synced >= 1; }, 8000), "READY + synced within 8 s (state %d)", host.state.load());
    EXPECT(c.hello["mode"] == "STUDIO" && c.hello["proto"] == "1", "HELLO STUDIO proto=1 (mode=%s proto=%s)", c.hello["mode"].c_str(), c.hello["proto"].c_str());
    EXPECT(!c.schemaHash.empty() && strcasecmp(c.schemaHash.c_str(), c.hello["schema"].c_str()) == 0, "recomputed schema hash == HELLO schema (%s / %s)", c.schemaHash.c_str(), c.hello["schema"].c_str());
    EXPECT(pmorSchemaCount() == 1853 && strcasecmp(c.hello["schema"].c_str(), "487E825A") == 0, "current schema pinned (drift alarm): 1853 entries, hash 487E825A (core %zu, hello %s)", pmorSchemaCount(), c.hello["schema"].c_str());
    EXPECT(c.schemaCount == pmorSchemaCount() && c.params.size() == pmorSchemaCount(), "schema %zu ids, params mirrored %zu (core has %zu)", c.schemaCount, c.params.size(), pmorSchemaCount());
    EXPECT(c.seq.size() == 3, "GET_SEQ 0..2 pulled (%zu)", c.seq.size());
    EXPECT(host.portOpen && simQ().find("mode=STUDIO") != std::string::npos, "device side is in STUDIO");
    EXPECT(c.badFrames == 0 && c.nakCount == 0, "no bad frames / NAKs (%d/%d)", c.badFrames, c.nakCount);

    printf("[single owner: flock]\n");
    { int fd = open(host.portPath().c_str(), O_RDWR | O_NOCTTY | O_NONBLOCK); EXPECT(fd >= 0 && flock(fd, LOCK_EX | LOCK_NB) != 0 && errno == EWOULDBLOCK, "a second opener cannot take the port lock"); if (fd >= 0) close(fd); }
    { CdcHost h2; h2.port = host.portPath(); h2.start(); sleepRender(1500); EXPECT(h2.busyRefusals > 0 && h2.opens == 0, "second CdcHost refused (busy %u, opens %u)", h2.busyRefusals.load(), h2.opens.load()); h2.stop(); }
    EXPECT(host.state == pmorhost::Client::READY, "first owner undisturbed");

    printf("[params: host SET_PARAM, device edits never echoed]\n");
    host.setParam(VOL, 0.37f);
    EXPECT(waitFor([&] { float v = -1; pmorParamGet(VOL, &v); return fabsf(v - 0.37f) < 1e-4f; }, 3000), "SET_PARAM reached the core through the queue");
    { std::string q = simQ(); EXPECT(fabs(atof(field(q, "val").substr(field(q, "val").find(':') + 1).c_str()) - 0.37) < 1e-3, "device holds 0.37 (%s)", q.c_str()); }
    int before = setParamFrames; simCmd("edit " + std::to_string(VOL) + " 0.81");
    EXPECT(waitFor([&] { float v = -1; pmorParamGet(VOL, &v); return fabsf(v - 0.81f) < 1e-4f; }, 4000), "device-side edit (P push) reached the core");
    sleepRender(300); EXPECT(setParamFrames == before, "no SET_PARAM sent back for a device edit (loop rule)");

    printf("[liveness: PING <= 2 s]\n");
    simQ(); sleepRender(6500); { std::string q = simQ(); unsigned gap = (unsigned)atoi(field(q, "maxgap_ms").c_str());
      EXPECT(gap > 0 && gap <= 2000, "largest gap between host frames over 6.5 s idle = %u ms (<= 2000)", gap); EXPECT(host.pingsSent >= 1, "PINGs sent (%u)", host.pingsSent.load()); }

    printf("[TEMPO + JOIN]\n");
    host.setTempo(124.5); EXPECT(waitFor([&] { return atoi(field(simQ(), "seeded").c_str()) == 124500; }, 3000), "TEMPO 124.5 -> device seeded 124500");
    simCmd("clock off"); host.join(5); EXPECT(waitFor([&] { return joinErr == 1; }, 3000) && joinCode == "noclock", "JOIN without a clock -> ERR noclock (%s)", joinCode.c_str());
    simCmd("clock on"); host.join(8); EXPECT(waitFor([&] { return joinOk == 1; }, 3000) && atoi(field(simQ(), "lastjoin").c_str()) == 8, "JOIN 8 accepted, device saw spp16=8 (tick_at %s)", joinTick.c_str());
    host.join(0x4000); EXPECT(waitFor([&] { return joinErr == 2; }, 2000) && joinCode == "arg", "JOIN out of range refused locally (%s)", joinCode.c_str());

    printf("[silence: device stops answering -> link lost -> resync]\n");
    int s0 = synced; simCmd("mute"); EXPECT(waitFor([&] { return host.state != pmorhost::Client::READY; }, 5000), "client notices 2 s of silence (state %d)", host.state.load());
    simCmd("unmute"); EXPECT(waitFor([&] { return host.state == pmorhost::Client::READY && synced > s0; }, 9000), "full resync after the device answers again (synced %d -> %d)", s0, synced);
    EXPECT(c.params.size() == pmorSchemaCount(), "params re-pulled (%zu)", c.params.size());

    printf("[STANDALONE: device drops behind the host's back]\n");
    s0 = synced; uint32_t rs0 = host.resyncs; simCmd("standalone"); EXPECT(simQ().find("mode=STANDALONE") != std::string::npos, "device is STANDALONE");
    EXPECT(waitFor([&] { return simQ().find("mode=STUDIO") != std::string::npos && host.state == pmorhost::Client::READY && synced > s0; }, 8000), "STATUS poll saw mode!=STUDIO -> re-HELLO -> STUDIO + full resync (resyncs %u)", host.resyncs.load() - rs0);
    EXPECT(host.resyncs > rs0, "resync counted");

    printf("[replug: unplug -> new pty -> found again]\n");
    uint32_t op0 = host.opens; s0 = synced; simCmd("unplug"); simLine("UNPLUGGED"); rmTree();
    EXPECT(waitFor([&] { return !host.portOpen; }, 3000), "port loss detected (EIO)"); EXPECT(host.state == pmorhost::Client::DISCONNECTED, "client DISCONNECTED (%d)", host.state.load());
    sleepRender(700); EXPECT(host.opens == op0, "no phantom open while unplugged");
    simCmd("replug"); std::string pty2 = simLine("PTY ").substr(4); EXPECT(pty2 != pty || true, "new pty %s", pty2.c_str()); mkTree(pty2);
    EXPECT(waitFor([&] { return host.opens == op0 + 1 && host.state == pmorhost::Client::READY && synced > s0; }, 10000), "reopened + HELLO STUDIO + full resync after replug (opens %u)", host.opens.load());
    EXPECT(simQ().find("mode=STUDIO") != std::string::npos, "device back in STUDIO");

    printf("[orderly stop: BYE]\n");
    host.stop(); EXPECT(simQ().find("mode=STANDALONE") != std::string::npos, "BYE on stop -> device STANDALONE (%s)", simQ().c_str());
    EXPECT(core.dropped == 0, "no events dropped from the queue (%u)", core.dropped.load());

    simCmd("quit"); int st; waitpid(simPid, &st, 0);
    sh("rm -rf " + R);
    printf("test_cdc: %d passed, %d failed\n", g_pass, g_fail);
    return g_fail ? 1 : 0;
}
