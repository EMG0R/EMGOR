# OCTANOID parts list (USB-A, 500 mA)

Compiled 2026-11-18. Collect links and specs only. Nothing purchased.
Convention: VERIFIED = read on the cited page/drawing/board file this session. UNVERIFIED = not confirmed, or taken from a search snippet only. Prices are the 1-9 qty price on the cited page unless noted.

Design basis (latest scope): the device runs from a plain USB-A port (5 V, 500 mA USB 2.0 or 900 mA USB 3.x). The same cable carries data to the Teensy 4.0 micro-USB. PD trigger is demoted to Appendix A. Solenoid retraction reels are 3D-printed (Reel section); the Baseus cable is superseded (Appendix B).

---

## 1. Parts table

### Solenoids (pick one family; 8x)

| Part | Qty | Unit price | Link | Key specs | Dimensions (mm) |
|---|---|---|---|---|---|
| **Mini Push-Pull Solenoid 5 V (PID 2776) - RECOMMENDED** | 8 | $4.95 ($4.46 at 10+) | https://www.adafruit.com/product/2776 ; drawing https://www.adafruit.com/images/product-files/2776/2776diagram.jpg | 5 V, 4.5 ohm +/-5%, 1.1 A, throw 3 mm / 80 g at 5 V (page). Drawing says 3.5 +/-0.2 stroke; DigiKey lists 4.20 mm: stroke figures conflict. 12.6 g. Leads UL1007 26 AWG, 50+/-5 (drawing) vs ~57 (page). Connector: 2-pin PH2 (drawing) vs "JST" (page). Duty cycle and life: NOT LISTED. | Body 12 x 11 x 20 (20.5 incl. rim). Overall with plunger 29.1 +/-0.4. Plunger: rear head dia 4 (protrudes 4.2), shaft dia 1.6, front head dia 3 (protrudes 3.5). Mounting: 2x plain dia 1.5 holes, 6 mm apart across the 12 mm face and 10 mm apart along it (diagonal pair, 11.66 mm centre distance), lower hole 5 mm from the plunger-side end. No thread. |
| Small Push-Pull Solenoid 12 V (PID 412) - PD-path alternative | 8 | $7.50 | https://www.adafruit.com/product/412 ; datasheet https://cdn-shop.adafruit.com/product-files/412/C514-datasheet.pdf ; drawing https://cdn-shop.adafruit.com/product-files/412/412_C514-B_diagram.PDF | 12 V, 40 ohm, 0.3 A, 3.6 W, duty 50% ED, insulation class B, temp rise 65 C max at 1 s on / 1 s off, life 50,000 cycles (1 s on / 1 s off), initial force ~0.5 N at 4 mm, retentive >=5 N. Stroke 5.5 mm (page) vs 4.9 (drawing). 39 g. Leads 24 AWG, 270+10 mm. Open frame. | Frame 29.7 tall x 14 x 17 (+0.25/-0.10); overall length 51.9 +/-0.1; armature tube dia 6.9; end cap dia 5 x 10 long; 18.2 +/-0.05 ear dimension. Mount = 2 slotted ears; hole spacing UNVERIFIED (not legible/dimensioned). |
| Medium Push-Pull Solenoid 5-6 V (PID 3992) | - | $7.50 | https://www.adafruit.com/product/3992 ; diagram https://cdn-shop.adafruit.com/product-files/3992/3992_diagram.jpg | 6 V rated, 6 ohm, 1 A at 6 V / 0.8 A at 5 V, 10 mm throw, armature dia 7, 68 g, lead ~200 mm. Duty cycle NOT LISTED. Too big/heavy for pods. Page body 27 long / tube 55.4; diagram 26 x 25 x 22 with 2x M3x0.5 holes (diagram ambiguous). | 26 x 25 x 22 (diagram), tube 55.4 |
| Large Push-Pull Solenoid 12 V (PID 413) - rejected | - | $14.95 | https://www.adafruit.com/product/413 | 12 V (9-12 V), ~12 ohm, 10 mm throw, 6 N at 50% duty, 144 g, 4x M3 threaded holes in base. Page current "~250 mA" contradicts 12 V/12 ohm = 1 A. | 40 long body |

### Controller, driver, LEDs

| Part | Qty | Unit price | Link | Key specs | Dimensions (mm) |
|---|---|---|---|---|---|
| Teensy 4.0 | 1 | $19.95 (Adafruit PID 4323, "No longer stocked"; PJRC discontinuing) ; $23.80 SparkFun in stock | https://www.adafruit.com/product/4323 ; https://www.sparkfun.com/teensy-4-0.html ; https://www.pjrc.com/store/teensy40.html | 3.3 V logic, micro-USB, ~100 mA at 600 MHz (Adafruit page), external 3.3 V pin max 250 mA (PJRC). VUSB-VIN pad pair on the bottom is cut to separate USB 5 V from VIN (PJRC; photo location UNVERIFIED). Analog pins are NOT 5 V tolerant. | 35.56 x 17.78 (1.4 x 0.7 in, SparkFun); Adafruit lists 36.8 x 18.0 x 4.6 |
| Adafruit I2C 8-ch Solenoid Driver (PID 6318) | 1 | $14.95 | https://www.adafruit.com/product/6318 ; board files https://github.com/adafruit/Adafruit-I2C-to-8-Channel-Solenoid-Driver-PCB | MCP23017 addr 0x20-0x27; 8x AO3406 (30 V, 3.6 A peak, 70 mohm); coil supply 3-24 V; logic 3 V or 5 V; STEMMA QT/Qwiic: YES (2x JST SH, board file: CONN3/CONN4). Flyback diodes are 1N4148 (SOD-323) per schematic (D2-D9): 1N4148 rating vs 1.1 A turn-off current UNVERIFIED. **Bulk capacitor: one 22 uF / 35 V electrolytic on V+ (C4) plus 10 uF ceramics; nothing larger.** No continuous per-channel or total current rating published. | Board 50.8 x 27.94 (page 51.0 x 28.0 x 10.2 incl. terminals). 4x plated dia 2.5 holes at (2.54,2.54), (48.26,2.54), (2.54,15.24), (48.26,15.24) = 45.72 x 12.7 spacing. Terminals: 2x 8-position 2.54 mm pitch along top edge (positions 1,3,5,7 = OUT, 2,4,6,8 = V+; 4 channels each); 2-position 3.5 mm pitch power block (V+, GND) at x=25.4, y=23.1. STEMMA QT at x=3.2 and x=47.6, y=8.9. |
| NeoPixel Mini Skinny strip, 60 LED/m (PID 2963) - RECOMMENDED | 1 m | $14.95/m (79 in stock) | https://www.adafruit.com/product/2963 | WS2812B or SK6812 (same protocol), 60 mA per LED at full white (page), 5 V. Page also says 2 A/m (9.5 W/m) max, which contradicts 60 x 60 mA = 3.6 A/m: use 60 mA/LED. | Width 7.5 (5 without casing) x 4 thick; pitch 16-17 |
| NeoPixel strip 60 LED/m black (PID 2508) | - | $14.95/m (1 m and 2 m out of stock); 3 m $42.50; 4 m $54.95 | https://www.adafruit.com/product/2508 | WS2812B 4-pin, 60 mA per LED, ~3.5 A/m max, IP65 casing removable | Width 12.5 x 4 thick, pitch 16.7 |
| Adafruit Pixel Shifter (PID 6066) - level shifter | 1 | $4.50 | https://www.adafruit.com/product/6066 | 74HCT2G34, 3-5 V supply, shifts 3.3 V logic up to 5 V, 2 lines. Replaces 74AHCT125 PID 1787 which is OUT OF STOCK. | 25.5 x 15.0 x 10.2 |
| 74AHCT125 quad level shifter (PID 1787) | - | $1.50 | https://www.adafruit.com/product/1787 | 4.5-5.5 V supply, OUT OF STOCK at Adafruit (third-party stock unconfirmed) | 20 x 6 x 3 (7 with pins) |

### USB-A power path (main)

| Part | Qty | Unit price | Link | Key specs | Dimensions (mm) |
|---|---|---|---|---|---|
| Supercap module 1 F, 5.5 V, 2 cells in series (Abracon ADCM-S05R5SA105RB) - RECOMMENDED STARTING POINT | 1 | $3.09 (DigiKey, listing, stock not shown) | https://www.digikey.com/en/products/result?keywords=ADCM-S05R5SA105RB ; datasheet https://abracon.com/datasheets/ADCM-S05R5S.pdf | 1 F 0/+30%, ESR 0.40 ohm max at 1 kHz, peak current 1.964 A max (1 s to half voltage), leakage 8 uA at 72 h, "No balancing required". | 16.5 x 8.5 x 22, pin spacing 12.0, lead dia 0.6 |
| Supercap module 5 F, 5.5 V (Abracon ADCM-S05R5SA505RB) | 1 | $4.39 (DigiKey, 429 in stock) | https://www.digikey.com/en/products/result?keywords=ADCM-S05R5SA505RB | 5 F, ESR 0.16 ohm max, peak current 7.638 A max, leakage 28 uA | 20.5 x 10.5 x 27, pin spacing 15.3 |
| Supercap cell 10 F, 2.7 V (Eaton HV1030-2R7106-R), 2x in series | 2 | $3.48 | https://www.digikey.com/en/products/detail/eaton-electronics-division/HV1030-2R7106-R/3878071 | 10 F -10/+30%, ESR 34 mohm at 100 Hz, 3,569 in stock. Series pair = 5 F, 5.4 V max, ESR ~68 mohm. Needs a balancing circuit (below). | dia 10.00 x 31.5 high (seated max), lead spacing 5.00 |
| Cell balancer for the 2x 2.7 V option | 1 | UNVERIFIED | ALD SABMB2 (found via search, no listing fetched) https://www.powerelectronictips.com/sabmb6-zero-power-board-balances-supercapacitors/ | Balances 0.1-3000 F cells in 3.3/4.2/5.0 V systems (search snippet). Not needed if using the Abracon modules or the LTC3225/LTC4425 chargers (both balance). | UNVERIFIED |
| Supercap charger eval board, LTC3225 (DC1220B) | 1 | UNVERIFIED | https://www.digikey.com/reference-designs/en/power-management/capacitor-chargers/977 (page lists "Quantity Available: 0" but spec table says "Normally In Stock": conflict) | Input 2.9-5.5 V, charge current resistor-programmed, **150 mA maximum**, output 4.8 V / 5.3 V, auto cell balance, 2 series cells, 20 uA quiescent, <1 uA from caps with input removed, short-circuit and thermal protection. | UNVERIFIED |
| Supercap charger eval board, LTC4425 (DC1589A) | 1 | UNVERIFIED | https://www.digikey.com/reference-designs/en/power-management/capacitor-chargers/2779 | Linear CC/CV charger, 2.7-5.5 V current-limited input, programmable (up to 2 A per vendor headline), 3 A peak limit, 2.45/2.7 V cell shunts, 4.9/5.4 V top-off, current-limited ideal diode and V/I monitor. Can be set to 250 mA. Stock shown as 1 unit (stale). | UNVERIFIED |
| USB current-limit switch IC, TPS2553 (6-pin SOT-23 DBV) | 1 | UNVERIFIED | https://www.ti.com/product/TPS2553 ; datasheet https://www.ti.com/lit/pdf/SLVS841 | Limit 75-1700 mA set by one resistor, 2.5-6.5 V, +/-6% at 1.7 A, constant-current mode (the "-1" variants latch off instead). **No hobbyist breakout found** (Adafruit/SparkFun/Pololu/Tindie searched); TI EVMs TPS2553DBVEVM-364 / DRVEVM-364 listed "not available". Dead-bug the SOT-23-6 or use as part of own proto. | SOT-23-6 ~2.9 x 1.6 (UNVERIFIED) |
| Resistor charge path (fallback) | 1 | commodity, UNVERIFIED listing | n/a | 20 ohm, 2 W: gives 250 mA at 0 V cap, RC taper. See Power budget (very slow for 5 F). | 2 W THT ~ 3.5 x 10 (UNVERIFIED) |
| Resettable fuse 500 mA hold / 1 A trip, 6 V, 1206 (SparkFun) | 1 | $0.50 | https://www.sparkfun.com/polymeric-resettable-fuse-ptc-6v-500ma.html | Ih 500 mA, It 1 A, 6 V max, time to trip 100 ms (page). Hold current derates when warm (UNVERIFIED). Alternative: Littelfuse 0402L050SLKR https://www.digikey.com/en/products/detail/littelfuse-inc/0402L050SLKR/3593837 (6 V, 500 mA hold, 0402). | 3.20 x 1.65 x 0.75 |
| Divider resistors for supercap voltage sense | 2 | commodity | n/a | 47 kohm (top) + 68 kohm (bottom), 1%, plus 100 nF at the pin. Vcap max 5.5 V gives 3.25 V (under Teensy 3.3 V ADC limit); divider current 48 uA; source impedance 27.8 kohm (Teensy ADC source-impedance guidance UNVERIFIED). Place a 3.3 V-safe analog pin e.g. A0. | THT/0603 |
| Bulk electrolytic 4700 uF 10 V (Adafruit PID 1589) | 1 | $1.95 | https://www.adafruit.com/product/1589 | Page title 10 V; description "10 V or greater"; image alt 16 V: rating UNVERIFIED. Fine at 5 V rail only. ESR/ripple not listed. | dia 13 x 25.4 +/-1, 4.5 g |
| 1000 uF 6.3-16 V electrolytic (Adafruit NeoPixel guidance: >=1000 uF, >=6.3 V across strip supply) | 1 | no current Adafruit listing found | https://learn.adafruit.com/ (search result only) | Source: Adafruit NeoPixel guidance via search snippet. Part link UNVERIFIED; buy any 1000 uF >=10 V radial. | ~dia 8-10 (UNVERIFIED) |
| USB-A 5 V tap | 1 | UNVERIFIED | n/a | Feeding charger/LEDs from Teensy VIN (VUSB-VIN pad intact; do NOT cut) vs splitting the cable with a USB-A/micro-B breakout. Teensy VIN current capacity from USB UNVERIFIED. | UNVERIFIED |

### Solenoid pod connectors, reel parts, hardware

| Part | Qty | Unit price | Link | Key specs | Dimensions (mm) |
|---|---|---|---|---|---|
| JST-PH 2-pin cable, female, 100 mm (PID 261) | 8-16 | $0.75 | https://www.adafruit.com/product/261 | 26 AWG (AWM 1007), 2-pin JST PH. Rating per contact UNVERIFIED (JST datasheet not read). | 100 long |
| JST-PH 2-pin SMT right-angle header (PID 1769) | 8 | $0.75 | https://www.adafruit.com/product/1769 | 2 pins; pitch and rating not on page | 8 wide x 9 high (with pins) |
| DIY Magnetic Connector, 8 pogo pins, 2.2 mm pitch (PID 5469) - detachable pod option | 8 | $9.95 | https://www.adafruit.com/product/5469 | Variants 6/7/8/9 pins only (no 2-pin). Parallel pins for V+ and OUT. Current per pin, holding force, size: NOT LISTED. | UNVERIFIED |
| Slip ring 12 mm, 6 wires, 2 A / 240 V (PID 775) - Reel | 8 | $17.50 ($15.75 at 10+; 9 in stock) | https://www.adafruit.com/product/775 | 6 circuits, 2 A per wire, 26 AWG leads (6 in), ~300 rpm (family rating, 736 page). 2 circuits per pod needed (V+, OUT). | dia 12 x 17 long |
| Slip ring with flange 22 mm, 6 wires (PID 736) - Reel alternative | 8 | $14.95 | https://www.adafruit.com/product/736 | 6 circuits, 2 A at 240 V, 26 AWG, 300 rpm | OD 22, flange 44; length NOT LISTED; flange holes size/spacing NOT LISTED |
| Slip ring 12 mm, 12 wires (PID 1195) | - | - | https://www.adafruit.com/product/1195 | 12 circuits, 2 A each (search snippet) | dia 12 x 20 |
| Flat power spring, Lesjofors SPS 0.40x10x10 (art. 8965) - Reel spring option B | 8 | UNVERIFIED | https://shop.lesjofors.com/it/en-US/all-products/flat-springs/power-springs-p-1012 | Strip 0.4 x 10 mm, torque 275 Nmm, shaft dia 12, housing Di 55; 224 in stock. Turns, length, price not shown. Torque likely too high for a 12.6 g pod (see Reel math). Also 8985 (housing 77), 8966 (0.5 x 10, 417 Nmm, shaft 15, housing 70). | Housing Di 55 x 10 wide |
| Donor 25 ft tape-measure spring - Reel spring option A | 8 | ~$10-15 per tape (UNVERIFIED) | e.g. Stanley PowerLock 33-425 (1 in x 25 ft) https://www.homelectrical.com/25-powerlock-wide-blade-pocket-measuring-tape-rule.stn-33425.1.html | Spring width and coil OD NOT PUBLISHED anywhere found; measure on teardown. Blade 25 ft x 1 in; listing case 4.5 x 7 in (case, not spring). | UNVERIFIED |
| Bearing 608ZZ, 8 x 22 x 7 | 8 | price not shown | https://3dprintingcanada.com/products/608zz-8-x-22-x-7-mm-ball-bearing | 8 bore, 22 OD, 7 wide, shielded. Flanged "F608" and a 12-mm-bore thin bearing (needed if the 12 mm ring rides through the hub) NOT researched. | 22 OD x 8 ID x 7 |
| Wire, 24 AWG silicone, 1.6 mm OD, red + black 50 ft each (BNTECHGO) | 2 sets | UNVERIFIED | https://www.newegg.com/p/0PY-012A-00144 (Newegg returned 403: identification of this listing as BNTECHGO is from a search snippet, UNVERIFIED) | OD 1.6 +/-0.1 mm, 100 ft total (50 ft per colour = 15.2 m). 8 pods x 3 m x 2 conductors = 48 m, so 2 sets (61 m) gives margin. | OD 1.6 |
| Wire alternative, Adafruit silicone 4-wire ribbon 26 AWG, 1 m (PID 3892) | 12+ | $1.95/m (54 in stock) | https://www.adafruit.com/product/3892 | 26 AWG, 1.5 mm per wire (+/-0.1), ribbon 6.0 x 1.3 total. Cut to 2 wires. Higher resistance (see budget). | 6.0 x 1.3 (4-wire) |
| Wire alternative, Adafruit 26 AWG silicone, 25 ft spools | - | $4.95 | https://www.adafruit.com/product/2514 | OD 1.4 mm (search snippet); some colours not stocked | OD 1.4 |
| Compression spring for pawl: McMaster 9434K37 | 1 pack (5) | UNVERIFIED | https://www.mcmaster.com/9434K37/ (page would not load; values from search snippet) | 302 stainless, 0.24 in OD, 0.196 in ID, 0.563 in long, 0.022 in wire. Rate/load UNVERIFIED. | 6.1 OD x 14.3 long |
| Pawl pivot: M3 shoulder screw, 4 mm shoulder x 8 mm, M3x0.5 | 8 | $1.22 ea in pack of 10 at $12.15 (search snippet) | https://www.zoro.com/zoro-select-precision-shoulder-screw-m3-050-thr-sz-4-mm-thr-lg-8-mm-shoulder-lg-18-8-stainless-steel-msb1-4/i/G2504521/ ; also https://accu-components.com/us/metric-socket-shoulder-screws/156649-SSH-M3-8-416-BL | Shoulder dia 4 x 8 long, thread M3x0.5 x 4. Head dimensions not read. 3 mm dowel pin alternative NOT researched. | shoulder 4 x 8 |
| Strain relief: Sealcon CD06MW-BR (M6 x 1.0 mini WADI) | 8 | quote only | https://www.sealconusa.com/product/cd06mw-br | Cable range 2-3.2 mm, hole 6 mm, nickel brass, locking nut NM-06-BR sold separately. Round cable only. | body 10 long, thread 6 long, flats 8, hole 6 |
| Heat-set inserts M3 x 4, brass, 50 pk (Adafruit PID 4255) | 1 | $5.95 | https://www.adafruit.com/product/4255 | OD 4.2, length 4, M3. Recommended hole size NOT LISTED. Stock shown "in stock" on product page; one category page showed out of stock. | OD 4.2 x 4 |
| Heat-set inserts M2.5 / M2 / M3 assortment (38-3D, 300 pc: 50 each) | 1 | $20 (search snippet, currency UNVERIFIED) | https://se.38-3d.co.uk/products/300-piece-heat-set-threaded-insert-assortment | Includes 50x M2.5. Adafruit does not sell M2.5 inserts (searched). An Adafruit guide BOM cites 100-pk tapered M2.5 x 0.45 brass inserts, 3.4 mm installed length (seller not named): https://learn.adafruit.com/lofi-hip-hop-raspberry-pi-radio-braincraft/3d-printed-case | M2.5: size per kit table, UNVERIFIED |
| M2.5 screws | 1 | UNVERIFIED | Adafruit has nylon only: https://www.adafruit.com/product/3299 (380 pc: 80x 4 mm, 80x 6 mm, 40x 10 mm) | No Adafruit metal M2.5 screws found; buy stainless M2.5 x 6/8 elsewhere. | n/a |
| Rubber feet: 3M Bumpon SJ5003 (hemisphere) | 1 pack | UNVERIFIED | https://multimedia.3m.com/mws/media/175691O/3mtm-bumpontm-protective-products.pdf | dia 11.2 x 5.1 high (3M datasheet via search). Also SJ5012 flat cylinder 12.7 dia x 3.5 and SJ5302 clear 7.94 dia x ~2.2. **Bumpon is polyurethane per a retailer listing, not silicone** (UNVERIFIED). | 11.2 x 5.1 |
| Silicone plunger-stop bumpers | - | - | none verified | No silicone bumper with a stated durometer found. One unverified lead: "fatloda 200 pcs clear silicone hemispherical bumpers" (desertcart listing, dimensions unknown). Alternative: cut a silicone O-ring/sheet. | UNVERIFIED |
| Pod clamp | - | - | none verified | No purchasable small pod clamp verified. Printed options (community designs, not products): magnetic soldering clamp https://blog.adafruit.com/2024/01/11/magnetic-soldering-clamp-3dthursday-3dprinting/ ; SNAPTOR https://blog.adafruit.com/2026/02/19/snaptor-the-clamp-that-keeps-biting-3dthursday-3dprinting/ | n/a |

---

## 2. Power budget (USB-A, 500 mA, 5 V; 2776 solenoids)

### Inputs (verified unless marked)
- Port: 500 mA (USB 2.0) or 900 mA (USB 3.x only after link configuration; coordinator-stated). A bus-powered device may only assume 100 mA before enumeration (USB 2.0 rule, knowledge not fetched, UNVERIFIED here). Teensy descriptor power request UNVERIFIED.
- Teensy 4.0: ~100 mA at 600 MHz (https://www.adafruit.com/product/4323).
- LED cap: 150 mA (set in firmware). Strip is 60 mA per LED at full white (https://www.adafruit.com/product/2963); 150 mA over a 1 m, 60-LED strip = 2.5 mA per LED = 4.2% of full scale (assumes current is linear in brightness: UNVERIFIED).
- Solenoid 2776: 4.5 ohm, 1.1 A (https://www.adafruit.com/product/2776). AO3406 Rds(on) 70 mohm (at its test gate drive; at MCP23017 3.3 V gate drive, UNVERIFIED).
- 3 m of 24 AWG, 2 conductors = 6 m. Wire resistance 84.2 mohm/m is a standard table value, NOT fetched: 0.505 ohm.
- Loop with wire: 4.5 + 0.07 + 0.505 = 5.075 ohm, so 0.985 A at 5.0 V and coil voltage 4.44 V (force drops, UNVERIFIED magnitude). With 26 AWG (133.8 mohm/m table value): 0.80 ohm, 0.93 A, 4.2 V at coil: worse.
- Charge per hit (15 ms pulse), upper bound ignoring coil L/R rise (L UNVERIFIED): 1.1 A x 15 ms = **16.5 mC** (14.8 mC with wire). Energy ~5 V x 16.5 mC = 82 mJ.

### Recharge current available
500 mA - 100 (Teensy) - 150 (LEDs) = **250 mA** for the supercap (matches a TPS2553 set to ~250 mA). Driver logic and the per-channel red LEDs are small and not itemised (UNVERIFIED). Polyfuse hold = 500 mA, so the fuse does not add headroom: the fuse guards faults only.
With LTC3225 the charge current ceiling is 150 mA, so use 150 mA in that column.

### Average load at 8 hits/s, 15 ms
Duty = 8 x 0.015 = 0.12 solenoid-equivalents. Average solenoid current = 0.12 x 1.1 = 0.132 A (0.118 A with wire). System average = 0.100 + 0.150 + 0.132 = **0.382 A**, under 500 mA. Margin 118 mA.

### Sustained hit rate (limited by recharge charge)
| Charge current | Hits/s (16.5 mC) | Hits/s (14.8 mC, with wire) |
|---|---|---|
| 250 mA (TPS2553 / LTC4425 set to 250 mA) | **15.2** | 16.9 |
| 150 mA (LTC3225 ceiling) | **9.1** | 10.1 |
8 hits/s needs 132 mA: met by both, only 14% margin with LTC3225.

### Refill after an 8-hit chord
Chord charge = 8 x 16.5 mC = 132 mC (118 mC with wire).
| | 1 F | 5 F |
|---|---|---|
| Voltage drop of the cap after chord (dV = Q/C) | 0.132 V | 0.026 V |
| Refill at 250 mA (t = Q/I, constant-current model) | 0.53 s | 0.53 s |
| Refill at 150 mA | 0.88 s | 0.88 s |
Constant-current time does not depend on C. Near full voltage the switch is no longer current-limited and the tail is RC with the series resistance (fuse + switch, UNVERIFIED, perhaps 0.5-1 ohm): tau ~0.5-1 s for 1 F, 2.5-5 s for 5 F. So 1 F recovers faster at the top end.

### Cold-boot charge (0 to 5.0 V)
Q = C x V; energy = 1/2 C V^2.
| | 1 F | 5 F |
|---|---|---|
| Charge | 5 C | 25 C |
| Energy | 12.5 J | 62.5 J |
| Time at 250 mA | **20 s** | **100 s** |
| Time at 150 mA | 33 s | 167 s |
Dissipation in a linear/current-limit switch (5 V - Vcap) x 0.25 A: 1.25 W at start, average 0.6 W: exceeds what a SOT-23-6 TPS2553 comfortably dissipates; thermal shutdown behaviour UNVERIFIED. Firmware must also hold charging until USB enumeration is done. The USB 2.0 limit on load capacitance at plug-in (10 uF) is a knowledge-only value, UNVERIFIED here: the charger must be current-limited so the dead cap is not seen as a short.
Resistor-only fallback (20 ohm, 250 mA at 0 V, tau = RC): 1 F = 20 s tau, 99% in ~92 s; 5 F = 100 s tau, 99% in ~460 s (7.7 min). Peak resistor dissipation 25 V^2 / 20 ohm = 1.25 W.

### Reservoir vs 1 V droop
Q available = C x 1 V.
| Reservoir | Q at 1 V | Hits (16.5 mC) |
|---|---|---|
| 4700 uF electrolytic | 4.7 mC | 0.28 (cannot cover even one hit) |
| 1 F module | 1.0 C | 60 |
| 5 F module (or 2x 10 F series) | 5.0 C | 303 |
ESR adds to droop during the pulse (I x ESR):
| Reservoir | ESR | 1 solenoid 1.1 A | 3 at once 3.3 A | 8 at once 8.8 A | Datasheet peak current |
|---|---|---|---|---|---|
| 1 F Abracon | 0.40 ohm | 0.44 V | 1.32 V (exceeds 1 V; and 3.3 A > 1.964 A rating) | n/a | 1.964 A: **1 solenoid at a time** |
| 5 F Abracon | 0.16 ohm | 0.18 V | 0.53 V | 1.41 V (and 8.8 A > 7.638 A rating) | 7.638 A: up to 6 at once (1.06 V droop) |
| 2x 10 F Eaton | 0.068 ohm | 0.07 V | 0.22 V | 0.60 V | not read |
Because the USB source can supply only 250 mA, any overlap is covered entirely by the cap. Recommendation: fire one pod at a time, stagger by >= 15 ms (an 8-hit chord = 120 ms), allow overlap of 2-3 only with the 5 F or 2x Eaton option, and gate firing on Vcap >= ~4.6 V (firmware, divider on A0).

### LiPo + PowerBoost 1000C (https://www.adafruit.com/product/2465) versus supercap
- Output 5.2 V, rated 1 A, boost switch limit gives ~2.5 A peak; charger IC MCP73871 max 1.8 A; load-sharing; LiPo must stay connected to handle spikes; page asks for a 2 A USB charger; battery charge current up to 1 A.
- Bursts: 2776 at 5.2 V = 1.16 A per pod; 2 pods = 2.3 A (inside the 2.5 A peak), 3 pods = 3.5 A (outside). So max 2 simultaneous. Supercap (5 F) allows up to 6 by datasheet. Supercap is better for bursts.
- Sustained: no warm-up, and 1 A rated output covers ~57 hits/s of 17 mC. PowerBoost is better for sustained rate and boot.
- USB-A constraint: the charge input defaults to up to 1 A per the page, which exceeds a 500 mA port. Whether the charge current can be reduced to a safe value was not verified (UNVERIFIED). LiPo adds protection/safety burden and shelf-life concerns.
- Verdict: worse for this requirement. Use the supercap path. PowerBoost only if a USB-A charge limit can be verified.

### Verdict for the 500 mA path
The math supports 2776 solenoids + 1 F supercap (or 5 F) + 250 mA charge path with firmware stagger and a voltage gate. Best charge-path part: LTC4425 eval board (programmable to 250 mA, balances, ideal diode). LTC3225 works but caps at 150 mA (9.1 hits/s). TPS2553 needs a custom board and has thermal risk at 5 V drop. Resistor fallback is functional only for 1 F.

---

## 3. Reel (x8): 3D-printed retractable reel, parts and envelope

### Parts (see table for links)
1. **Slip ring**: Adafruit PID 775: 12 mm dia x 17 mm, 6 circuits, 2 A/wire, 26 AWG leads. 736 (22 mm OD, 44 mm flange) is the bigger option, length unlisted. No Adafruit 2-circuit capsule exists (searched); a 2-wire capsule from other vendors was not verified.
2. **Spring**: A) donor tape-measure spring (dimensions unpublished; measure); B) Lesjofors 8965 power spring (0.4 x 10 mm, 275 Nmm, shaft 12, housing 55). Needs ~30 spool revolutions (below). A flat power spring typically gives far fewer turns (UNVERIFIED), so option A is the better fit; or gear the spring.
3. **Bearing**: 608ZZ 8 x 22 x 7. The 12 mm ring and the 8 mm axle conflict if the ring goes through the hub: open design item.
4. **Wire**: 24 AWG 1.6 mm silicone, 2 conductors (BNTECHGO), or 26 AWG alternatives.
5. **Pawl**: stainless compression spring 9434K37 (6.1 OD x 14.3) + M3 shoulder screw (4 x 8).
6. **Strain relief**: Sealcon CD06MW-BR (6 mm hole, cable 2-3.2 mm). Fits a round twisted pair at 3.2 mm (top of range, marginal). It does not fit a flat 1.6 x 3.2 ribbon (diagonal 3.58 mm): use a printed slot or twist the pair.

### Spool math for 3 m of wire (24 AWG, 1.6 mm OD per conductor)
Core (hub) OD 18 mm: 12 mm slip ring + 3 mm wall. Radial layer pitch = wire thickness.

**Design A (recommended): flat zip, two wires side by side, 1.6 radial x 3.2 axial.**
Area per unit length = 1.6 x 3.2 = 5.12 mm^2. Volume for 3 m = 3000 x 5.12 = 15,360 mm^3; with 10% margin 16,896 mm^3.
Capacity by winding OD (layers = floor(radial depth / 1.6); length per lane = layers x 2 pi r_mean; one lane is 3.2 mm wide):
- Winding OD 50 (R 25, depth 16): 10 layers, r_mean = 9 + 0.8 + 1.6 x 4.5 = 17.0 mm; per lane 1068 mm; 3 lanes = 3204 mm (+6.8% over 3000) in 9.6 mm; **4 lanes = 4272 mm in 12.8 mm**.
- Winding OD 45 (R 22.5): 8 layers, r_mean 15.4, per lane 774 mm; 4 lanes = 3096 mm (+3.2%) in 12.8 mm.
- Winding OD 40 (R 20): 6 layers, r_mean 13.8, per lane 520 mm; 6 lanes = 3121 mm (+4%) in 19.2 mm.
Check by volume at OD 50: pi (25^2 - 9^2) = 1709 mm^2; 16,896 / 1709 = 9.9 mm width: agrees with 3 lanes (9.6 mm) at near zero margin, so use 4 lanes.
Revolutions to pay out 3 m: 10 layers x 3 lanes = 30 turns (the spring must supply ~30 revolutions).
**Reel design envelope (design A): winding OD 50, winding width 13 (4 lanes + 0.2), flanges OD 54 x 2 thick; overall spool width 17 mm = slip ring length (17). Hub OD 18, bore 12.4 for the ring.**

**Design B (grommet-compatible): twisted pair, round 3.2 mm.**
Layers = floor(16/3.2) = 5, r_mean = 9 + 1.6 + 3.2 x 2 = 17.0, per lane 534 mm, lane width 3.2: 6 lanes = 3204 mm in 19.2 mm. Envelope: OD 50 winding, width 19.4, flanges OD 54, total ~23.4 mm.

### Spring torque sanity
Lesjofors 8965: 275 Nmm / 9 mm hub radius = 30.6 N, or 11 N at the full 25 mm radius, versus a 12.6 g pod (0.12 N). That is a hard yank and a ratchet needing > 30 N hold. UNVERIFIED how the torque falls over 30 turns. A tape-measure spring is likely closer to the right force: measure. Housing Di 55 mm sits next to a 54 mm spool: coaxial stack.

### Wire voltage drop at the pod (USB path)
24 AWG: 0.505 ohm loop (0.985 A, 4.44 V at coil); 22 AWG (53.2 mohm/m table value, UNVERIFIED): 0.32 ohm. Slip-ring contact resistance and 26 AWG lead resistance not published (UNVERIFIED).

---

## 4. Dimensions for Fusion

All millimetres. Verified unless flagged.

| Envelope | Size | Source |
|---|---|---|
| Solenoid 2776 body | 12 W x 11 D x 20 L (20.5 with rim) | 2776 drawing |
| 2776 overall with plunger | 29.1 +/-0.4; rear head dia 4 protrudes 4.2; front head dia 3 protrudes 3.5; shaft dia 1.6 | drawing |
| 2776 mounting holes | 2x dia 1.5, 6 across the 12 mm face, 10 along it, lower 5 from plunger end | drawing |
| 2776 lead exit | at body end, 26 AWG, 2-pin PH2 plug | drawing |
| Solenoid 412 frame (alt) | 29.7 x 14 x 17 (+0.25/-0.10), length 51.9, tube dia 6.9, cap dia 5 x 10, ear dim 18.2; ear hole spacing UNVERIFIED | 412 drawing |
| Solenoid 3992 (alt) | 26 x 25 x 22; 2x M3x0.5; overall incl. tube UNVERIFIED | diagram |
| Driver board | 50.8 x 27.94 x 10.2; holes dia 2.5 at 45.72 x 12.7 spacing, 2.54 from the edges; terminals along the top edge | board file |
| Teensy 4.0 | 35.56 x 17.78 (listing 36.8 x 18.0 x 4.6); micro-USB connector overhang UNVERIFIED | SparkFun, Adafruit |
| Pixel Shifter | 25.5 x 15.0 x 10.2 | PID 6066 |
| LED strip PID 2963 | 7.5 wide x 4 thick, pitch 16-17 | PID 2963 |
| Supercap 1 F | 16.5 x 8.5 x 22, pins 12.0 | Abracon datasheet |
| Supercap 5 F | 20.5 x 10.5 x 27, pins 15.3 | Abracon datasheet |
| Supercap Eaton x2 | dia 10 x 31.5 each, pin spacing 5.0 | DigiKey |
| Electrolytic 4700 uF | dia 13 x 25.4 | PID 1589 |
| Polyfuse | 3.2 x 1.65 x 0.75 | SparkFun |
| Slip ring 775 | dia 12 x 17 | PID 775 |
| Slip ring 736 | dia 22, flange dia 44; length UNVERIFIED | PID 736 |
| Bearing 608ZZ | 8 bore x 22 OD x 7 | listing |
| Power spring housing | Di 55 (8965), 77 (8985), 70 (8966); strip 10 wide | Lesjofors |
| Pawl spring | 6.1 OD x 14.3 long | UNVERIFIED snippet |
| Pawl pivot | shoulder dia 4 x 8, thread M3 x 4 | search listings |
| Grommet | hole 6, M6x1, body 10, flats 8 | Sealcon |
| JST-PH 2-pin SMT header | 8 wide x 9 tall | PID 1769 |
| Heat-set insert M3 x 4 | OD 4.2 x 4; M2.5 size UNVERIFIED | PID 4255 |
| Rubber foot SJ5003 | dia 11.2 x 5.1 | 3M |
| **Reel design envelope** | Hub OD 18, bore 12.4; winding OD 50; winding width 13 (design A); flange OD 54 x 2; spool width 17; spring housing 55 Di coaxial (+10 wide); exit slot 1.6 x 3.2 (A) or 6 hole (B) | math in section 3 |

---

## 5. Unverified / open

- Solenoid 2776: duty cycle, life rating, force curve, true stroke (3 vs 3.5 vs 4.2), connector type (PH2 vs JST), coil inductance. Pod life at 8 hits/s is unknown; 412 is rated only 50,000 cycles at 1 s on/1 s off.
- 412 ear-hole spacing; 3992 diagram vs listing dimensions; 413 current figure.
- Driver: flyback diode 1N4148 rating against 1.1 A turn-off; per-channel and total current rating; AO3406 Rds(on) at 3.3 V gate.
- Teensy: VUSB-VIN pad photo/location; VIN current capacity from USB; descriptor power request (100 vs 500 mA); Teensy stock (Adafruit no longer stocked).
- 5 V tap method: VIN pin vs cable split.
- Wire resistance values (84.2, 133.8, 53.2 mohm/m) are standard AWG table figures, not fetched. Linear LED current vs brightness is an assumption.
- BNTECHGO wire listing (Newegg 403), price, and exact link; 22 AWG silicone 2-conductor not found.
- Supercap charge path: no off-the-shelf breakout found for TPS2553 or any 250 mA charger; LTC3225 DC1220B and LTC4425 DC1589A stock/price unverified; TPS2553 thermal behaviour at 5 V drop; ALD balancer listing.
- Abracon 1 F/5 F DigiKey links are search pages (direct product pages not retrievable); Abracon 1 F stock not shown.
- 1000 uF electrolytic part link; any 25 V cap for Appendix A.
- Resistor values and listings for divider and 20 ohm fallback are commodity, no link.
- PowerBoost 1000C: whether USB charge current can be limited below 1 A.
- Magnetic pogo: current per pin, size, holding force (PID 5469); JST-PH current rating.
- Reel: tape-measure spring dimensions and force; Lesjofors turns/length/price; 12 mm-bore bearing; dowel pin; McMaster 9434K37 page; pawl spring rate; whether a flat power spring can deliver 30 turns.
- Silicone plunger bumpers: none verified; 3M Bumpon material is polyurethane per a retailer listing; pod clamp none verified; M2.5 metal screws; M2.5 insert hole size.
- USB 2.0 inrush capacitance limit (10 uF) and 100 mA pre-enumeration rule quoted from knowledge, not fetched.

---

## Appendix A: USB-C PD path (demoted)

PD fact: 12 V is OPTIONAL. Adafruit USB-PD guide: "12V - an exceedingly useful voltage in retrofitting projects - is an optional part of the specification" (https://learn.adafruit.com/usb-pd-hacks/things-to-know). Wikipedia (https://en.wikipedia.org/wiki/USB_hardware) lists the PD 2.0 v1.2 normative levels as 5, 9, 15, 20 V and its power-rules table has no 12 V row. Fallback when a requested voltage is missing: Adafruit guide (via fetch) says the source supplies the next lower voltage (12 V request gives 9 V); a search summary of the same guide said "default voltage": conflict, UNVERIFIED. Apple adapters skip 12 V (Hackster, search snippet, UNVERIFIED).

Parts:
- Adafruit PD Dummy Breakout HUSB238 (PID 5807): $5.95, 24.5 x 20.2 x 4.9, 5 V default, jumper-selectable 9/12/15/18/20 V, up to 20 V 5 A, I2C optional. https://www.adafruit.com/product/5807
- Adafruit PD Dummy I2C or Switchable (PID 5991): $9.95, 29.1 x 20.3 x 10.1, DIP switches 5-20 V. https://www.adafruit.com/product/5991
- CH224K trigger boards: generic marketplace boards (e.g. https://www.flyingtech.co.uk/product/usb-c-pd-trigger-module-5v-9v-12v-15v-20v-adjustable-voltage-selector-board/, chip UNVERIFIED). CH224K config: CFG1 resistor to GND 6.8k = 9 V, 24k = 12 V, 56k = 15 V, NC = 20 V; digital CFG pins must not exceed 3.7 V; no I2C, no PPS (https://done.land/components/power/powersupplies/usb/usbtriggers/ch224/).
- USB-C receptacle with 5.1 k CC pull-downs: Adafruit USB Type C Breakout, Downstream (PID 4090), $2.95, 20.4 x 14.2 x 5.0, 5.1 k on CC1 (page says up to 1.5 A requested; 3 A depends on the source's Rp). https://www.adafruit.com/product/4090
- 5 V buck for Teensy + LEDs: Pololu D24V22F5, 5.3-36 V in, 2.5 A, 17.8 x 17.8 x 7.9 (0.7 x 0.7 x 0.31 in). https://www.pololu.com/product/2858/specs
- Caps: Adafruit 1589 (10 V or greater, UNVERIFIED) is not safe at 12/15 V; use >= 25 V parts (listing UNVERIFIED).
- Current-limited e-fuse option for supercap path on PD: PN Labs FlexTrip, 3-22 V, 0.5/1/2/3/5/5.5 A, $20.99, ramps output ~1 V/ms, latches at 2x limit (https://lectronz.com/products/flextrip-adjustable-current-e-fuse-3-22-v-55-a). Board size UNVERIFIED.

PD math (solenoid 412, 40 ohm, 15 ms pulse, 8 hits/s = 0.12 duty):
| Rail | I per pod | 8 at once | Avg solenoid I | Q per hit | Energy per hit |
|---|---|---|---|---|---|
| 9 V | 0.225 A | 1.8 A (16 W) | 27 mA | 3.4 mC | 30 mJ |
| 12 V | 0.300 A | 2.4 A (29 W) | 36 mA | 4.5 mC | 54 mJ |
| 15 V | 0.375 A | 3.0 A (45 W, over rating: 25% above 12 V, 5.6 W vs 3.6 W coil) | 45 mA | 5.6 mC | 84 mJ |
Teensy + LEDs 0.46 A at 5 V (2.3 W) through the buck adds ~0.17-0.28 A at 15-9 V (90% efficiency assumed). 4700 uF at a 1 V droop supplies 4.7 mC: about one hit. Force at 9 V falls roughly as V^2 (~56% of 12 V, UNVERIFIED; Adafruit says lower voltage is weaker and slower). At 12 V a 3 A source covers all 8 pods firing together; at 15 V N <= 7 or add reservoir.

## Appendix B: Baseus retractable cable (superseded by printed reel)

Baseus Free2Pull Mini 100W 2 m: listed at retailers (e.g. https://homescreen.pl/en/kable-usb-c-do-usb-c/124981-baseus-free2pull-mini-100w-usb-c-usb-c-2m-white-6932172668631.html) with only title data. Baseus store lists 3.3 ft / 6.6 ft / 2-pack, $16.99 (3.3 ft), PC + TPE, 100 W, 480 Mbps, no gauge, no stage count, no reel size (https://baseus.com/products/free2draw-mini-retractable-usb-c-cable-100w). The "7 stage" claim: one retailer listing only (UNVERIFIED); other 3.3 ft models show 4 stages (Android Central, ~50 g, 1.1/1.9/2.7/3.3 ft). 2 m weight 141 g (single listing, UNVERIFIED). Reel size 60.7 dia x 28.8 mm belongs to the 1 m Free2Draw, a different model. Wire gauge: not published. Cheaper 2-pack alternatives: MINLU 1.2 m 2-pack (Newegg listing, https://www.newegg.com/p/0J2-0146-000H4, 403 on fetch); iOttie Basix 100 W 2-pack, 3.3 ft (Best Buy, fetch timed out).
