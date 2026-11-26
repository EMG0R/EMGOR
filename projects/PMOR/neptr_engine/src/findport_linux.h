// findport_linux.h -- find PMOR's CDC port on Linux. Replaces max/pmor_findport.h (macOS ioreg).
// PMOR is matched by USB vendor id 0xCAFE ONLY (never by name, never by "first ttyACM": demiurge_io owns the Teensy, vendor 16c0). Sysfs is read, no device is opened.
//   /sys/class/tty/ttyACM*/device -> USB interface dir; idVendor lives in one of its parents.
//   Preferred path: the /dev/serial/by-id/* symlink that points at that tty (stable across renumbering); else /dev/<tty>.
// `root` prefixes /sys and /dev so tests can stage a fake tree.
#pragma once
#include <ctype.h>
#include <stdio.h>
#include <dirent.h>
#include <limits.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>
#include <algorithm>
#include <string>
#include <vector>

namespace neptr {

struct PortInfo { std::string tty, path, vid, pid, product; };

inline std::string readSmall_(const std::string& p) {
    FILE* f = fopen(p.c_str(), "r"); if (!f) return ""; char b[64] = {0}; if (!fgets(b, sizeof b, f)) b[0] = 0; fclose(f);
    std::string s = b; while (!s.empty() && (s.back() == '\n' || s.back() == '\r' || s.back() == ' ')) s.pop_back(); return s;
}
inline std::string lower_(std::string s) { for (auto& c : s) c = (char)tolower((unsigned char)c); return s; }

inline std::vector<PortInfo> findPmorPorts(const std::string& root = "", const std::string& vid = "cafe") {
    std::vector<PortInfo> out;
    std::vector<std::string> ttys;
    if (DIR* d = opendir((root + "/sys/class/tty").c_str())) {
        while (dirent* e = readdir(d)) if (!strncmp(e->d_name, "ttyACM", 6)) ttys.push_back(e->d_name);
        closedir(d);
    }
    std::sort(ttys.begin(), ttys.end());
    std::vector<std::pair<std::string, std::string>> byid;     // (symlink path, tty it names)
    const std::string bd = root + "/dev/serial/by-id";
    if (DIR* d = opendir(bd.c_str())) {
        while (dirent* e = readdir(d)) {
            if (e->d_name[0] == '.') continue;
            char t[PATH_MAX]; ssize_t n = readlink((bd + "/" + e->d_name).c_str(), t, sizeof t - 1); if (n <= 0) continue; t[n] = 0;
            const char* s = strrchr(t, '/'); byid.push_back({bd + "/" + e->d_name, s ? s + 1 : t});
        }
        closedir(d);
    }
    for (const std::string& tty : ttys) {
        char rp[PATH_MAX]; if (!realpath((root + "/sys/class/tty/" + tty + "/device").c_str(), rp)) continue;
        std::string dir = rp, v, p, prod;
        for (int up = 0; up < 4 && !dir.empty() && dir != "/"; up++) {          // interface -> device -> (hub)
            v = readSmall_(dir + "/idVendor"); if (!v.empty()) { p = readSmall_(dir + "/idProduct"); prod = readSmall_(dir + "/product"); break; }
            size_t s = dir.rfind('/'); if (s == std::string::npos || s == 0) break; dir.resize(s);
        }
        if (lower_(v) != lower_(vid)) continue;
        PortInfo pi; pi.tty = tty; pi.vid = v; pi.pid = p; pi.product = prod; pi.path = root + "/dev/" + tty;
        for (auto& b : byid) if (b.second == tty) { pi.path = b.first; break; }
        out.push_back(pi);
    }
    if (out.size() > 1) {                         // another cafe-vendor device (a hobby VID is shared by projects): keep the ones that name themselves PMOR / Pocket OpGorator, if any do
        std::vector<PortInfo> named;
        for (auto& pi : out) { std::string n = lower_(pi.product + " " + pi.path); if (n.find("pocket") != std::string::npos || n.find("pmor") != std::string::npos || n.find("opgorator") != std::string::npos) named.push_back(pi); }
        if (!named.empty()) out = named;
    }
    return out;
}

}  // namespace neptr
