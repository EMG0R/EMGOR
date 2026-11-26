// pmor_sim_pty -- simulated PMOR behind a pseudo-terminal, for phase 2 (no real serial device is ever touched).
//   stdout: "PTY <slave path>" at start and after every replug; replies to control lines on stdin.
//   stdin commands: q | mute | unmute | standalone | unplug | replug | clock on|off | edit <id> <value> | patch <slot> (PMOR loads another patch: PATCH_CHANGED, params unchanged) | quit
//   q prints: Q mode=<MODE> seeded=<bpm_milli> joins=<n> lastjoin=<spp> maxgap_ms=<max gap between host frames since last q> frames=<n> val=<id>:<v> ...
#include <poll.h>
#include <pty.h>
#include <fcntl.h>
#include <termios.h>
#include <unistd.h>
#include <time.h>
#include <string>
#include "sim_device.h"

static int g_master = -1, g_slave = -1; static bool g_mute = false;
static uint64_t g_frames = 0; static uint32_t g_lastRx = 0, g_maxGap = 0;
static uint32_t mono() { struct timespec t; clock_gettime(CLOCK_MONOTONIC, &t); return (uint32_t)(t.tv_sec * 1000 + t.tv_nsec / 1000000); }

static void newPty() {
    if (g_master >= 0) { close(g_master); close(g_slave); }
    char name[128]; struct termios t; cfmakeraw(&t);
    if (openpty(&g_master, &g_slave, name, &t, nullptr) != 0) { perror("openpty"); _exit(1); }
    fcntl(g_master, F_SETFL, O_NONBLOCK);
    printf("PTY %s\n", name); fflush(stdout);
}
static void pump() {
    sim::now = 1000 + mono();
    char b[4096]; ssize_t n;
    while ((n = read(g_master, b, sizeof b)) > 0) {
        for (ssize_t i = 0; i < n; i++) if (b[i] == '\n') { g_frames++; uint32_t t = mono(); if (g_lastRx) g_maxGap = std::max(g_maxGap, t - g_lastRx); g_lastRx = t; }
        protoRx((const uint8_t*)b, (size_t)n);
    }
    protoPoll();
    std::string o; o.swap(sim::toHost);
    if (g_mute) return;                                  // silent device: bytes are dropped
    size_t off = 0; while (off < o.size()) { ssize_t w = write(g_master, o.data() + off, o.size() - off); if (w > 0) off += (size_t)w; else if (errno == EAGAIN) { usleep(1000); } else break; }
}

int main() {
    setvbuf(stdin, nullptr, _IONBF, 0);          // poll() on fd 0 must see every pending line: stdio read-ahead hid back-to-back commands (hang)
    sim::boot(); newPty();
    char line[256];
    struct pollfd pf = { 0, POLLIN, 0 };
    for (;;) {
        pump();
        if (poll(&pf, 1, 2) > 0 && (pf.revents & POLLIN)) {
            if (!fgets(line, sizeof line, stdin)) break;
            double a = 0, v = 0; char w[16] = {0};
            if (!strncmp(line, "quit", 4)) break;
            else if (!strncmp(line, "q", 1) && line[1] != 'u') {
                float x = 0; uint16_t id = pmorParamId(PD_SYNTH, 257); pmorParamGet(id, &x);
                printf("Q mode=%s seeded=%u joins=%zu lastjoin=%d maxgap_ms=%u frames=%llu val=%u:%.4f\n", protoModeName(protoMode()), sim::seeded, sim::joinsSeen.size(), sim::joinsSeen.empty() ? -1 : (int)sim::joinsSeen.back(), g_maxGap, (unsigned long long)g_frames, (unsigned)id, x);
                g_maxGap = 0; fflush(stdout);
            }
            else if (!strncmp(line, "mute", 4)) g_mute = true;
            else if (!strncmp(line, "unmute", 6)) g_mute = false;
            else if (!strncmp(line, "standalone", 10)) { protoConnected(false); protoConnected(true); }       // DTR blip: the device falls back to STANDALONE, the host does not know
            else if (!strncmp(line, "unplug", 6)) { protoConnected(false); close(g_master); close(g_slave); g_master = g_slave = -1; printf("UNPLUGGED\n"); fflush(stdout); }
            else if (!strncmp(line, "replug", 6)) { if (g_master < 0) { newPty(); protoConnected(true); } }
            else if (sscanf(line, "clock %15s", w) == 1) sim::joinClock = !strcmp(w, "on");
            else if (sscanf(line, "patch %lf", &a) == 1) { sim::slot = (uint8_t)a; sim::epoch++; }
            else if (sscanf(line, "edit %lf %lf", &a, &v) == 2) pmorParamSet((uint16_t)a, (float)v);
        }
        if (g_master < 0) usleep(2000);
    }
    return 0;
}
