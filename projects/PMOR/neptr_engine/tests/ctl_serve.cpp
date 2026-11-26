// ctl_serve: the REAL EngineCore + Router + Control with NO audio device and NO MIDI: blocks are rendered on a wall clock and thrown away.
// For end-to-end checks of web/server.py against the real control.h (run on twink, never as the live engine).  ctl_serve PORT [SECONDS]
#include <time.h>
#include <stdio.h>
#include <stdlib.h>
#include "control.h"
using namespace neptr;
int main(int argc, char** argv) {
    static EngineCore core; core.boot(true); static Router router(core); core.paramBudget = 128;
    Control::Deps d; d.core = &core; d.router = &router; d.presetsDir = "/tmp/ctl_serve_presets"; d.samplesDir = "/tmp/ctl_serve_samples";
    d.status = [](CtlStatus& s) { s.bpm = 120; s.cdc = "off"; };
    static Control ctl(d); const int port = ctl.start(argc > 1 ? atoi(argv[1]) : 0); if (port < 0) { fprintf(stderr, "bind failed\n"); return 1; }
    printf("control on 127.0.0.1:%d\n", port); fflush(stdout);
    const double secs = argc > 2 ? atof(argv[2]) : 30; double t = 0; float L[BLOCK], R[BLOCK];
    while (t < secs) { core.renderBlock(L, R, BLOCK); t += BLOCK / 48000.0; struct timespec s = { 0, (long)(BLOCK / 48000.0 * 1e9) }; nanosleep(&s, nullptr); }
    ctl.stop(); return 0;
}
