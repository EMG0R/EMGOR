// OCTANOID engine: 8x Adafruit 3992 on an Adafruit 6318 (MCP23017 port A, arms 1-8 = GPA0-7) via STEMMA QT.
// Feather M4 Express. Driven from octanoid.html (Chrome Web Serial, 115200). All settings autosave to flash.
//
// MODES   0 RANDOM  random enabled arm each step (never the same twice in a row when >1 enabled)
//         1 SEQ     8 x 16-step grid, pattern length 1..16
//         2 EUCLID  per-arm euclidean rhythm (k hits over n steps, rotation) -> polymeter
//         3 ORBIT   chase around the ring; MUTATE = chance to reverse direction
//         4 DRIFT   markov walk: mostly neighbours, sometimes skips, rare jumps
// GLOBAL  bpm, division (steps per beat), density (hit probability), swing, humanize (late jitter),
//         velocity spread (shorter random pulses), mutate (per-bar pattern evolution), ratchet chance,
//         polyphony (max arms per step), arm enable mask.
// STRENGTH  hit ms = neutral[arm] + situational[arm] + master bias  (velocity never goes below neutral+situ)
//
// PROTECTION (sized for 3992: 6 ohm, 0.83 A / 4.2 W on at 5 V; 6318: AO3406 3.6 A peak, flyback diodes):
//   pulse hard-limited 5..100 ms (each arm has its own pulse; velocity spread stays inside the limits); >=30 ms off between hits per arm; per-arm thermal budget = 25% sustained
//   duty with a 3 s burst reserve (excess hits are skipped, never weakened); up to all 8 coils on at once (poly sets the cap);
//   1 s watchdog; outputs forced off at boot and read back after every pulse.
//   pulses are NON-BLOCKING: each arm has its own off-time, released from loop(); no hit ever waits on another's pulse.
//
// Serial commands:  s <key> <val>   keys: bpm div pulse mode dens swing human vel mut rat poly len en run
//                   s bias <0..50>  master bias   t <arm> <ms>  neutral (5..100)   u <arm> <-50..50>  situational
//                   q <arm> <hex16>  seq row      e <arm> <k> <n> <rot>  euclid      h <arm> [ms]  manual hit
//                   ?  full state     d  restore defaults     U <len> <crc32hex>  serial self-update (see README.md / flash.py)
#include <Adafruit_MCP23X17.h>
#include <Adafruit_NeoPixel.h>
#include <Adafruit_SleepyDog.h>
#include <FlashStorage_SAMD.h>
#include <Adafruit_TinyUSB.h>

// USB-MIDI in (neuralgrid, EMGOR 2026-12-02): ch 12 notes 36-43 = arms 1-8. Velocity is IGNORED:
// every strike uses that arm's own strength from the settings (EMGOR: not paired to intensity). Hits go through the same lookahead queue + fire() limits as
// the sequencer. While MIDI notes arrive (2 s window) the internal sequencer is silent; cfg.run untouched.
Adafruit_USBD_MIDI usbMidi;
const uint8_t MIDI_CH = 11, MIDI_NOTE0 = 36;
const uint32_t MIDI_HOLD_MS = 2000;
uint32_t midiAt = 0; bool midiSeen = false;

const uint32_t PULSE_MIN_US = 5000, PULSE_MAX_US = 100000, MIN_OFF_US = 30000;
const float    DUTY_MAX = 0.25, BURST_MS = 3000.0;
const uint8_t  HARD_MAX_ON = 8, NARM = 8;   // all 8 may fire together (EMGOR 2026-12-02: supply holds; was 3)
const uint32_t MAGIC = 0x0C7A0105, MAGIC_PREV = 0x0C7A0104;
const uint32_t LOOKAHEAD_US = 40000;   // every sequenced hit is scheduled this far ahead so per-arm align can fire early

struct Cfg {
  uint32_t magic;
  float    bpm;
  uint32_t pulse_us;
  uint8_t  div, mode, dens, swing, human, vel, mut, rat, poly, len, en, run;
  uint16_t seq[NARM];
  uint8_t  ek[NARM], eN[NARM], er[NARM];
  uint8_t  apul[NARM];          // per-arm MINIMUM pulse, ms (shortest that still hits)
  uint8_t  bias;                // MASTER bias, ms added to every arm
  int8_t   sit[NARM];           // per-arm SITUATIONAL bias, ms (+/-): orientation, height, etc.
  // ---- v0105 (appended; older saves migrate) ----
  uint8_t  lat[NARM];           // per-arm ALIGN, ms (0..40): how long that arm takes to strike; it fires this much early
  uint8_t  wake;                // WAKE boost, ms added to an arm's first hit after it sat idle
  uint8_t  wakeS;               // idle seconds before the wake boost applies
} cfg;

void newDefaults() {   // fields added in v0105
  for (int a = 0; a < NARM; a++) cfg.lat[a] = 10;
  cfg.wake = 8; cfg.wakeS = 3;
}
void defaults() {
  cfg.magic = MAGIC; cfg.bpm = 120; cfg.pulse_us = 30000;
  cfg.div = 4; cfg.mode = 0; cfg.dens = 100; cfg.swing = 0; cfg.human = 0; cfg.vel = 0;
  cfg.mut = 0; cfg.rat = 0; cfg.poly = 3; cfg.len = 16; cfg.en = 0xFF; cfg.run = 0;   // boots silent: blank control mode (EMGOR 2026-12-02)
  const uint16_t demo[NARM] = {0, 0, 0, 0, 0, 0, 0, 0};   // blank pattern (no random/demo on a fresh board)
  const uint8_t k[NARM] = {3, 5, 2, 7, 3, 4, 5, 2}, n[NARM] = {8, 16, 5, 12, 7, 9, 13, 6};
  for (int a = 0; a < NARM; a++) { cfg.seq[a] = demo[a]; cfg.ek[a] = k[a]; cfg.eN[a] = n[a]; cfg.er[a] = 0; cfg.apul[a] = 30; }
  cfg.bias = 0; for (int a = 0; a < NARM; a++) cfg.sit[a] = 0;
  newDefaults();
}

Adafruit_MCP23X17 mcp;
Adafruit_NeoPixel px(1, PIN_NEOPIXEL, NEO_GRB + NEO_KHZ800);
uint8_t addr = 0;
uint32_t hits = 0, skipped = 0, stepIdx = 0;
float heat[NARM];
uint32_t lastOff[NARM], lastLeak = 0;
uint8_t lastArm = 0; int8_t dir = 1;
bool dirty = false; uint32_t dirtyAt = 0;

struct Pend { uint32_t t; uint8_t m; bool used; uint8_t v; } q[64];

inline uint8_t R100() { return random(100); }
// Only print when the host is actually draining the port: a CDC write blocks while the host's buffer is full,
// and a port held open but unread (a restore script) blocked loop() past the 1 s watchdog -> reboot, settings lost.
bool ser() { return (bool)Serial && Serial.availableForWrite() >= 64; }

// ---------- hardware ----------
extern uint8_t onMask;
void allOff() {
  onMask = 0;
  for (int i = 0; i < 3; i++) { mcp.writeGPIOA(0x00); if (mcp.readGPIOA() == 0) return; }
}
void leak() {
  uint32_t now = micros(); float dt = (now - lastLeak) / 1000.0; lastLeak = now;
  for (int a = 0; a < NARM; a++) { heat[a] -= dt * DUTY_MAX; if (heat[a] < 0) heat[a] = 0; }
}
uint32_t armPulse(uint8_t a) {
  int32_t mn = ((int32_t)cfg.apul[a] + cfg.sit[a]) * 1000;                       // neutral + situational = this arm's floor
  if (cfg.wake && (micros() - lastOff[a]) > (uint32_t)cfg.wakeS * 1000000UL) mn += (int32_t)cfg.wake * 1000;   // idle arm: break static friction
  int32_t p = mn + (int32_t)cfg.bias * 1000;                                      // + master
  if (cfg.vel) p -= (int32_t)((float)p * 0.5 * cfg.vel / 100.0 * (random(1000) / 1000.0));
  if (p < mn) p = mn;                                                             // velocity never goes below the arm's minimum
  return constrain(p, (int32_t)PULSE_MIN_US, (int32_t)PULSE_MAX_US);
}
// Launch lead for arm a: align (travel) + wake (a rested plunger starts slow on static friction, so it leaves
// early by the same `wake` ms it gets as extra pulse). Capped at the lookahead so a hit is never launched late.
uint32_t leadUs(int a) {
  uint32_t l = (uint32_t)cfg.lat[a] * 1000;
  if (cfg.wake && (micros() - lastOff[a]) > (uint32_t)cfg.wakeS * 1000000UL) l += (uint32_t)cfg.wake * 1000;
  return min(l, LOOKAHEAD_US);
}
uint8_t limitPoly(uint8_t m) {
  uint8_t cap = constrain(cfg.poly, 1, HARD_MAX_ON);
  while (__builtin_popcount(m) > cap) { uint8_t b; do b = random(NARM); while (!(m & (1 << b))); m &= ~(1 << b); }
  return m;
}
// Non-blocking pulses: fire() switches coils on and records each arm's off-time; service() (called every loop)
// switches them off on time. Nothing ever waits on a pulse, so no hit is delayed by another arm's pulse length.
uint8_t onMask = 0; uint32_t offAt[NARM];
// Write and read back: a dropped I2C write (5 V sag) used to leave a coil latched on with nothing retrying it.
void writeOut() { for (int i = 0; i < 3; i++) { mcp.writeGPIOA(onMask); if (mcp.readGPIOA() == onMask) return; } }
// Stuck-on guard (2026-12-02): every 20 ms read the driver; any output on that the firmware didn't switch on
// is forced off and reported {"stuck":mask}. Also caps any coil at PULSE_MAX_US + 20 ms whatever offAt says.
uint32_t lastGuard = 0;
void guard() {
  uint32_t now = micros();
  if (now - lastGuard < 20000) return;
  lastGuard = now;
  uint8_t rb = mcp.readGPIOA(), extra = rb & ~onMask;
  if (extra) {
    for (int i = 0; i < 3; i++) { mcp.writeGPIOA(onMask); if ((mcp.readGPIOA() & ~onMask) == 0) break; }
    if (ser()) { Serial.print("{\"stuck\":"); Serial.print(extra); Serial.println("}"); }
  }
  for (int a = 0; a < NARM; a++)
    if ((onMask & (1 << a)) && (int32_t)(now - offAt[a]) > (int32_t)(PULSE_MAX_US + 20000)) offAt[a] = now;  // service() drops it next
}
void service() {
  guard();
  if (!onMask) return;
  uint32_t now = micros(); uint8_t off = 0;
  for (int a = 0; a < NARM; a++) if ((onMask & (1 << a)) && (int32_t)(now - offAt[a]) >= 0) off |= 1 << a;
  if (!off) return;
  onMask &= ~off; writeOut();
  for (int a = 0; a < NARM; a++) if (off & (1 << a)) lastOff[a] = now;
  if (!onMask) { allOff(); px.setPixelColor(0, 0, 0, 0); px.show(); }
}
void fire(uint8_t m, bool manual = false, uint32_t ovr = 0) {
  service();
  if (!manual) m &= cfg.en;
  if (!manual && cfg.mode != 1 && cfg.mode != 2) m = limitPoly(m);   // SEQ/EUCLID: every programmed note plays
  if (!m) return;
  leak();
  uint32_t now = micros(), p[NARM]; uint8_t ok = 0, bad = 0; const char* why = "";
  for (int a = 0; a < NARM; a++) if (m & (1 << a)) {
    p[a] = ovr ? constrain(ovr, PULSE_MIN_US, PULSE_MAX_US) : armPulse(a);
    if (onMask & (1 << a)) { bad |= 1 << a; why = "busy"; continue; }            // still mid-pulse
    if ((now - lastOff[a]) < MIN_OFF_US) { bad |= 1 << a; why = "rate"; continue; }
    if (heat[a] + p[a] / 1000.0 * (1 - DUTY_MAX) > BURST_MS) { bad |= 1 << a; why = "thermal"; continue; }
    if (__builtin_popcount(onMask | ok | (1 << a)) > (manual ? HARD_MAX_ON : constrain(cfg.poly, 1, HARD_MAX_ON))) { bad |= 1 << a; why = "poly"; continue; }  // coils on at once, all modes + MIDI (EMGOR 2026-12-02: max 3)
    ok |= 1 << a;
  }
  if (bad) { skipped += __builtin_popcount(bad);
    if (ser()) { Serial.print("{\"x\":"); Serial.print(bad); Serial.print(",\"why\":\""); Serial.print(why); Serial.println("\"}"); } }
  if (!ok) { if (bad) { px.setPixelColor(0, 255, 90, 0); px.show(); } return; }
  uint32_t t0 = micros();
  for (int a = 0; a < NARM; a++) if (ok & (1 << a)) { offAt[a] = t0 + p[a]; heat[a] += p[a] / 1000.0; }
  onMask |= ok; writeOut();
  uint8_t rb = mcp.readGPIOA();                       // did the driver actually latch the outputs on?
  if ((rb & ok) != ok && ser()) { Serial.print("{\"lx\":"); Serial.print(ok & ~rb); Serial.println("}"); }
  px.setPixelColor(0, 120, 0, 255); px.show();
  hits++;
  if (ser()) { Serial.print("{\"h\":"); Serial.print(ok); Serial.println("}"); }
}

// ---------- generators ----------
uint8_t nEnabled() { return __builtin_popcount(cfg.en); }
uint8_t nextEnabled(uint8_t from, int8_t d) {
  for (int i = 1; i <= NARM; i++) { uint8_t a = (from + d * i + NARM * 4) % NARM; if (cfg.en & (1 << a)) return a; }
  return from;
}
uint8_t pickRandom() {
  uint8_t c = nEnabled(); if (!c) return 0xFF;
  for (int tries = 0; tries < 32; tries++) {
    uint8_t a = random(NARM);
    if ((cfg.en & (1 << a)) && (c == 1 || a != lastArm)) return a;
  }
  return nextEnabled(lastArm, 1);
}
bool euclid(uint8_t k, uint8_t n, uint32_t i) { return n && k && ((i * k) % n) < k; }

uint8_t genMask(uint32_t s) {
  uint8_t m = 0;
  switch (cfg.mode) {
    case 0: { if (R100() < cfg.dens) { uint8_t a = pickRandom(); if (a != 0xFF) { lastArm = a; m = 1 << a; } } } break;
    case 1: { uint8_t st = s % max<uint8_t>(1, cfg.len);
              for (int a = 0; a < NARM; a++) if ((cfg.seq[a] >> st) & 1 && R100() < cfg.dens) m |= 1 << a; } break;
    case 2: { for (int a = 0; a < NARM; a++) if (euclid(cfg.ek[a], cfg.eN[a], s + cfg.er[a]) && R100() < cfg.dens) m |= 1 << a; } break;
    case 3: { if (!nEnabled()) break; if (R100() < cfg.mut) dir = -dir;
              lastArm = nextEnabled(lastArm, dir); if (R100() < cfg.dens) m = 1 << lastArm; } break;
    case 4: { if (!nEnabled()) break; uint8_t r = R100(); int8_t sg = random(2) ? 1 : -1;
              uint8_t tgt = r < 55 ? (lastArm + sg + NARM) % NARM : r < 85 ? (lastArm + 2 * sg + NARM) % NARM : random(NARM);
              lastArm = (cfg.en & (1 << tgt)) ? tgt : nextEnabled(tgt, sg);
              if (R100() < cfg.dens) m = 1 << lastArm; } break;
  }
  return m;
}

void barMutate() {                       // runs at each bar start; RAM-only evolution (saved only with your edits)
  if (!cfg.mut) return;
  if (cfg.mode == 1) {
    for (int a = 0; a < NARM; a++) if ((cfg.en & (1 << a)) && R100() < cfg.mut)
      cfg.seq[a] ^= 1 << random(max<uint8_t>(1, cfg.len));
  } else if (cfg.mode == 2) {
    if (R100() < cfg.mut) { uint8_t a = random(NARM); if (cfg.eN[a]) cfg.er[a] = (cfg.er[a] + 1) % cfg.eN[a]; }
  }
}

// ---------- state I/O ----------
void arr8(const char* k, const uint8_t* v, bool sgn = false) {
  Serial.print(",\""); Serial.print(k); Serial.print("\":[");
  for (int a = 0; a < NARM; a++) { if (a) Serial.print(','); if (sgn) Serial.print((int8_t)v[a]); else Serial.print(v[a]); }
  Serial.print(']');
}
void report() {
  if (!ser() || Serial.availableForWrite() < 192) return;
  Serial.print("{\"cfg\":1,\"bpm\":"); Serial.print(cfg.bpm, 1);
  Serial.print(",\"pulse\":"); Serial.print(cfg.pulse_us); Serial.print(",\"bias\":"); Serial.print(cfg.bias);
  const char* k[] = {"div","mode","dens","swing","human","vel","mut","rat","poly","len","en","run"};
  uint8_t* v[] = {&cfg.div,&cfg.mode,&cfg.dens,&cfg.swing,&cfg.human,&cfg.vel,&cfg.mut,&cfg.rat,&cfg.poly,&cfg.len,&cfg.en,&cfg.run};
  for (int i = 0; i < 12; i++) { Serial.print(",\""); Serial.print(k[i]); Serial.print("\":"); Serial.print(*v[i]); }
  Serial.print(",\"seq\":["); for (int a = 0; a < NARM; a++) { if (a) Serial.print(','); Serial.print(cfg.seq[a]); } Serial.print(']');
  arr8("ek", cfg.ek); arr8("eN", cfg.eN); arr8("er", cfg.er); arr8("apul", cfg.apul); arr8("sit", (const uint8_t*)cfg.sit, true); arr8("lat", cfg.lat);
  Serial.print(",\"wake\":"); Serial.print(cfg.wake); Serial.print(",\"wakeS\":"); Serial.print(cfg.wakeS);
  Serial.print(",\"addr\":"); Serial.print(addr);
  Serial.print(",\"build\":\"" __DATE__ " " __TIME__ "\""); Serial.println("}");
}
void status() {
  if (!ser()) return;
  leak();
  Serial.print("{\"st\":1,\"heat\":[");
  for (int a = 0; a < NARM; a++) { if (a) Serial.print(','); Serial.print((int)(100 * heat[a] / BURST_MS)); }
  Serial.print("],\"hits\":"); Serial.print(hits); Serial.print(",\"skip\":"); Serial.print(skipped);
  Serial.print(",\"run\":"); Serial.print(cfg.run); Serial.println("}");
}
void markDirty() { dirty = true; dirtyAt = millis(); }
void save() {
  allOff(); Watchdog.reset();
  EEPROM.put(0, cfg); EEPROM.commit();
  Watchdog.reset(); dirty = false;
  if (ser()) Serial.println("{\"saved\":1}");
}

// ---------- serial self-update (flashes over the app's own USB serial; bootloader never needed) ----------
// Image is staged in bank B (0x40000+), CRC-checked, then a RAM-resident copier moves it to 0x4000 and resets.
// Bootloader (0x0000-0x3FFF) is never touched, so a direct-USB double-tap flash always remains as recovery.
#define UPD_APP   0x4000UL
#define UPD_STAGE 0x40000UL
#define UPD_MAX   0x3C000UL
#define UPD_PG    512UL
#define UPD_BLK   8192UL

static inline void nvmWait() { while (!(NVMCTRL->STATUS.reg & NVMCTRL_STATUS_READY)) {} }
static void nvmErase(uint32_t a) { nvmWait(); NVMCTRL->ADDR.reg = a; NVMCTRL->CTRLB.reg = NVMCTRL_CTRLB_CMDEX_KEY | NVMCTRL_CTRLB_CMD_EB; nvmWait(); }
static void nvmPage(uint32_t a, const uint32_t* src) {
  nvmWait(); NVMCTRL->CTRLB.reg = NVMCTRL_CTRLB_CMDEX_KEY | NVMCTRL_CTRLB_CMD_PBC; nvmWait();
  volatile uint32_t* d = (volatile uint32_t*)a;
  for (uint32_t i = 0; i < UPD_PG / 4; i++) d[i] = src[i];
  NVMCTRL->ADDR.reg = a; NVMCTRL->CTRLB.reg = NVMCTRL_CTRLB_CMDEX_KEY | NVMCTRL_CTRLB_CMD_WP; nvmWait();
}
static uint32_t crc32(const uint8_t* p, uint32_t n) {
  uint32_t c = 0xFFFFFFFF;
  while (n--) { c ^= *p++; for (int k = 0; k < 8; k++) c = (c >> 1) ^ (0xEDB88320 & (0 - (c & 1))); }
  return ~c;
}
static void cacheOff() { CMCC->CTRL.reg = 0; while (CMCC->SR.reg & CMCC_SR_CSTS) {} CMCC->MAINT0.reg = CMCC_MAINT0_INVALL; }
static void cacheOn()  { CMCC->MAINT0.reg = CMCC_MAINT0_INVALL; CMCC->CTRL.reg = CMCC_CTRL_CEN; }

// Runs from RAM with IRQs off: nothing in here may touch flash-resident code or data.
__attribute__((section(".ramfunc"), noinline, long_call)) void ramCopyAndReset(uint32_t n) {
  for (uint32_t o = 0; o < n; o += UPD_BLK) {
    while (!(NVMCTRL->STATUS.reg & NVMCTRL_STATUS_READY)) {}
    NVMCTRL->ADDR.reg = UPD_APP + o; NVMCTRL->CTRLB.reg = NVMCTRL_CTRLB_CMDEX_KEY | NVMCTRL_CTRLB_CMD_EB;
  }
  for (uint32_t o = 0; o < n; o += UPD_PG) {
    while (!(NVMCTRL->STATUS.reg & NVMCTRL_STATUS_READY)) {}
    NVMCTRL->CTRLB.reg = NVMCTRL_CTRLB_CMDEX_KEY | NVMCTRL_CTRLB_CMD_PBC;
    while (!(NVMCTRL->STATUS.reg & NVMCTRL_STATUS_READY)) {}
    volatile uint32_t* d = (volatile uint32_t*)(UPD_APP + o);
    const volatile uint32_t* s = (const volatile uint32_t*)(UPD_STAGE + o);
    for (uint32_t i = 0; i < UPD_PG / 4; i++) d[i] = s[i];
    NVMCTRL->ADDR.reg = UPD_APP + o; NVMCTRL->CTRLB.reg = NVMCTRL_CTRLB_CMDEX_KEY | NVMCTRL_CTRLB_CMD_WP;
  }
  while (!(NVMCTRL->STATUS.reg & NVMCTRL_STATUS_READY)) {}
  SCB->AIRCR = (0x5FAUL << 16) | SCB_AIRCR_SYSRESETREQ_Msk;
  for (;;) {}
}

void update(char* s) {
  unsigned long n = 0, want = 0;
  if (sscanf(s + 1, "%lu %lx", &n, &want) != 2 || n == 0 || n > UPD_MAX) { Serial.println("{\"upd\":\"bad\"}"); return; }
  allOff(); for (auto& p : q) p.used = false;
  if (dirty) save();
  uint32_t np = (n + UPD_PG - 1) / UPD_PG * UPD_PG;
  cacheOff();
  NVMCTRL->CTRLA.bit.WMODE = NVMCTRL_CTRLA_WMODE_MAN_Val;
  for (uint32_t o = 0; o < np; o += UPD_BLK) { Watchdog.reset(); nvmErase(UPD_STAGE + o); }
  Serial.println("{\"upd\":\"ready\"}");
  static uint32_t buf[UPD_PG / 4];
  for (uint32_t got = 0; got < n;) {
    uint32_t len = min((uint32_t)UPD_PG, (uint32_t)(n - got)), k = 0, t0 = millis();
    memset(buf, 0xFF, sizeof(buf));
    uint8_t* b = (uint8_t*)buf;
    while (k < len) {
      Watchdog.reset();
      int av = Serial.available();
      if (av > 0) { k += Serial.readBytes(b + k, min((uint32_t)av, len - k)); t0 = millis(); }
      else if (millis() - t0 > 4000) { cacheOn(); Serial.println("{\"upd\":\"timeout\"}"); return; }
    }
    nvmPage(UPD_STAGE + got, buf);
    got += len;
    Serial.println("k");
  }
  Watchdog.reset();
  uint32_t c = crc32((const uint8_t*)UPD_STAGE, n);
  if (c != want) { cacheOn(); Serial.print("{\"upd\":\"crc\",\"got\":\""); Serial.print(c, HEX); Serial.println("\"}"); return; }
  Serial.println("{\"upd\":\"ok\"}"); Serial.flush(); delay(100);
  Watchdog.disable();
  __disable_irq();
  ramCopyAndReset(np);
}

void handle(char* s) {
  char c = s[0]; char key[12] = {0}; long a = 0, b = 0, d = 0; float f = 0;
  switch (c) {
    case 's':
      if (sscanf(s + 1, "%11s", key) == 1 && strstr(s + 1, key)) {
        const char* vp = strstr(s + 1, key) + strlen(key); f = strtof(vp, nullptr);
        String K(key); long v = (long)f;
        if (K == "bpm")   cfg.bpm = constrain(f, 20.0, 300.0);
        else if (K == "div")   cfg.div = constrain(v, 1, 8);
        else if (K == "pulse") { cfg.pulse_us = constrain(v, (long)PULSE_MIN_US, (long)PULSE_MAX_US); for (int i = 0; i < NARM; i++) cfg.apul[i] = cfg.pulse_us / 1000; }
        else if (K == "mode")  cfg.mode = constrain(v, 0, 4);
        else if (K == "dens")  cfg.dens = constrain(v, 0, 100);
        else if (K == "swing") cfg.swing = constrain(v, 0, 75);
        else if (K == "human") cfg.human = constrain(v, 0, 30);
        else if (K == "vel")   cfg.vel = constrain(v, 0, 100);
        else if (K == "mut")   cfg.mut = constrain(v, 0, 100);
        else if (K == "rat")   cfg.rat = constrain(v, 0, 100);
        else if (K == "poly")  cfg.poly = constrain(v, 1, HARD_MAX_ON);
        else if (K == "bias")  cfg.bias = constrain(v, 0, 50);
        else if (K == "wake")  cfg.wake = constrain(v, 0, 30);
        else if (K == "wakeS") cfg.wakeS = constrain(v, 1, 60);
        else if (K == "len")   cfg.len = constrain(v, 1, 16);
        else if (K == "en")    cfg.en = v & 0xFF;
        else if (K == "run")   cfg.run = v ? 1 : 0;
        markDirty();
      } break;
    case 'q': { unsigned int hx = 0; if (sscanf(s + 1, "%ld %x", &a, &hx) == 2 && a >= 0 && a < NARM) { cfg.seq[a] = hx & 0xFFFF; markDirty(); } } break;
    case 'e': { long r = 0;
              if (sscanf(s + 1, "%ld %ld %ld %ld", &a, &b, &d, &r) >= 3 && a >= 0 && a < NARM) {
                cfg.eN[a] = constrain(d, 1, 16); cfg.ek[a] = constrain(b, 0, cfg.eN[a]); cfg.er[a] = constrain(r, 0, cfg.eN[a] - 1); markDirty(); } } break;
    case 't': if (sscanf(s + 1, "%ld %ld", &a, &b) == 2 && a >= 0 && a < NARM) { cfg.apul[a] = constrain(b, PULSE_MIN_US / 1000, PULSE_MAX_US / 1000); markDirty(); } break;
    case 'h': { char* e; a = strtol(s + 1, &e, 10); float ms = strtof(e, nullptr);   // h <arm> [ms]
              if (e != s + 1 && a >= 0 && a < NARM) fire(1 << a, true, ms > 0 ? (uint32_t)(ms * 1000) : 0); } return;
    case 'U': update(s); return;
    case 'l': if (sscanf(s + 1, "%ld %ld", &a, &b) == 2 && a >= 0 && a < NARM) { cfg.lat[a] = constrain(b, 0, LOOKAHEAD_US / 1000); markDirty(); } break;
    case 'u': if (sscanf(s + 1, "%ld %ld", &a, &b) == 2 && a >= 0 && a < NARM) { cfg.sit[a] = constrain(b, -50, 50); markDirty(); } break;
    case 'd': defaults(); markDirty(); break;
    case '?': break;
    default: return;
  }
  report();
}

// ---------- main ----------
uint32_t stepUs() { return (uint32_t)(60000000.0 / (cfg.bpm * cfg.div)); }

void setup() {
  usbMidi.begin();     // before Serial: composite CDC (flash.py updater) + MIDI
  if (TinyUSBDevice.mounted()) { TinyUSBDevice.detach(); delay(10); TinyUSBDevice.attach(); }   // re-enumerate so the host sees the MIDI interface
  Serial.begin(115200);
  px.begin(); px.setBrightness(20);
  Cfg st; EEPROM.get(0, st);
  if (st.magic == MAGIC) cfg = st;
  else if (st.magic == MAGIC_PREV) { cfg = st; cfg.magic = MAGIC; newDefaults(); markDirty(); }   // keep tuning, add new fields
  else defaults();
  for (int i = 0; i < NARM; i++) cfg.lat[i] = constrain(cfg.lat[i], 0, LOOKAHEAD_US / 1000);
  cfg.run = 0;   // ALWAYS boot with the internal sequencer stopped: only hits from MIDI/serial (EMGOR 2026-12-02)
  if (cfg.wake > 30) cfg.wake = 8; cfg.wakeS = constrain(cfg.wakeS, 1, 60);
  cfg.pulse_us = constrain(cfg.pulse_us, PULSE_MIN_US, PULSE_MAX_US);
  for (int i = 0; i < NARM; i++) cfg.apul[i] = constrain(cfg.apul[i], PULSE_MIN_US / 1000, PULSE_MAX_US / 1000);
  if (cfg.bias > 50) cfg.bias = 0;
  for (int i = 0; i < NARM; i++) cfg.sit[i] = constrain(cfg.sit[i], -50, 50);
  for (uint8_t x = 0x20; x <= 0x27 && !addr; x++) if (mcp.begin_I2C(x)) addr = x;
  Wire.setClock(400000);   // 400 kHz: a GPIO write takes ~80 us instead of ~300 us at the 100 kHz default
  if (!addr) { px.setPixelColor(0, 255, 0, 0); px.show(); while (1) { if (ser()) Serial.println("{\"err\":\"6318 not found\"}"); delay(1000); } }
  for (uint8_t p = 0; p < 8; p++) mcp.pinMode(p, OUTPUT);
  for (uint8_t p = 8; p < 16; p++) mcp.pinMode(p, INPUT);
  allOff();
  randomSeed(analogRead(A0) ^ micros());
  lastLeak = micros();
  for (int a = 0; a < NARM; a++) lastOff[a] = micros() - MIN_OFF_US;
  Watchdog.enable(1000);
}

void loop() {
  static char line[48]; static uint8_t ll = 0;
  static uint32_t next = micros(), lastSt = 0;
  Watchdog.reset();
  service();
  // USB recovery (2026-12-02): on replug the host often fails SET_CONFIGURATION (error -62, 5 V sag) and gives up, leaving
  // no serial/MIDI port. Unconfigured for 6 s -> drop off the bus and re-attach, so the host enumerates again. Never mid-pulse.
  { static uint32_t lost = 0;
    if (TinyUSBDevice.mounted()) lost = 0;
    else if (!lost) lost = millis() | 1;
    else if (millis() - lost > 6000 && !onMask) { TinyUSBDevice.detach(); delay(50); TinyUSBDevice.attach(); lost = millis() | 1; } }
  while (Serial.available()) {
    char ch = Serial.read();
    if (ch == '\n' || ch == '\r') { if (ll) { line[ll] = 0; handle(line); ll = 0; } }
    else if (ll < sizeof(line) - 1) line[ll++] = ch;
  }
  service();
  if (millis() - lastSt > 300) { lastSt = millis(); status(); }
  service();
  // autosave: never mid-pulse, and only when nothing is due for 80 ms (a flash write blocks ~tens of ms)
  if (dirty && millis() - dirtyAt > 1500 && !onMask) {
    uint32_t n0 = micros(); bool clear = !cfg.run || (int32_t)(next - n0) > 80000;
    for (auto& p : q) if (p.used && (int32_t)(p.t - n0) < 80000) clear = false;
    if (clear || millis() - dirtyAt > 15000) save();
  }

  uint32_t now = micros();
  { uint8_t pk[4];
    while (usbMidi.readPacket(pk)) {
      uint8_t st = pk[1], n = pk[2], v = pk[3];
      if ((st & 0xF0) == 0x90 && (st & 0x0F) == MIDI_CH && v && n >= MIDI_NOTE0 && n < MIDI_NOTE0 + NARM) {
        uint8_t a = n - MIDI_NOTE0; midiAt = millis(); midiSeen = true;
        // notes arriving within 3 ms are one chord: they share the first one's strike time (USB/host jitter removed)
        static uint32_t chordT = 0; uint32_t nu = micros();
        if (nu - chordT > 3000) chordT = nu;
        uint32_t ta = chordT + LOOKAHEAD_US - leadUs(a);
        for (auto& p : q) if (!p.used) { p = {ta, (uint8_t)(1 << a), true, v}; break; }
      }
    }
    now = micros(); }
  { uint8_t due = 0; for (auto& p : q) if (p.used && (int32_t)(now - p.t) >= 0) {
      p.used = false; due |= p.m; }
    if (due) fire(due); }
  const bool midiLive = midiSeen && millis() - midiAt < MIDI_HOLD_MS;

  static uint32_t frac = 0;                      // step length in 1/256 us, so the tempo never drifts from rounding
  if (!cfg.run || midiLive) { next = micros(); frac = 0; return; }
  if ((int32_t)(now - next) < 0) return;
  uint32_t su = stepUs();
  uint32_t s = stepIdx++;
  const uint32_t stepT = next;                   // the exact grid time of this step (not when loop() noticed it)
  uint32_t su256 = (uint32_t)(60000000.0 * 256.0 / (cfg.bpm * cfg.div));
  frac += su256; next += frac >> 8; frac &= 0xFF;
  if ((int32_t)(micros() - next) > (int32_t)su) { next = micros() + su; frac = 0; }   // don't burst-catch-up after a stall
  uint8_t barLen = (cfg.mode == 1) ? max<uint8_t>(1, cfg.len) : 16;
  if (s % barLen == 0) barMutate();
  uint8_t m = genMask(s);
  if (ser()) { Serial.print("{\"p\":"); Serial.print(s); Serial.println("}"); }
  if (!m) return;
  uint32_t t = stepT + LOOKAHEAD_US + ((s & 1) ? (uint32_t)(su * cfg.swing / 200.0) : 0) + (cfg.human ? random(cfg.human * 1000UL) : 0);
  bool rat = cfg.rat && R100() < cfg.rat;
  for (int a = 0; a < NARM; a++) if (m & (1 << a)) {
    uint32_t ta = t - leadUs(a);                                  // strike time minus this arm's travel (+ wake lead) = launch time
    for (auto& p : q) if (!p.used) { p = {ta, (uint8_t)(1 << a), true, 0}; break; }
    if (rat) for (auto& p : q) if (!p.used) { p = {ta + su / 2, (uint8_t)(1 << a), true, 0}; break; }
  }
}
