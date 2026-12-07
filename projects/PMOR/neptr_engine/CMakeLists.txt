# neptr_engine: pmor_core (verbatim, from ../pmor_core) rendered natively on aarch64 as `pmor-engine`.
# Standalone project: reads the repo, writes only under its own build dir. See README in check.sh header.
cmake_minimum_required(VERSION 3.16)
project(neptr_engine C CXX)
set(CMAKE_CXX_STANDARD 14)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_CXX_EXTENSIONS ON)
if(NOT CMAKE_BUILD_TYPE)
  set(CMAKE_BUILD_TYPE Release)
endif()
# identical to the repo's host build: bit-exact, no FMA contraction, no fast-math
set(CMAKE_CXX_FLAGS_RELEASE "-O2")
add_compile_options(-ffp-contract=off -fno-fast-math -Wall)

get_filename_component(REPO ${CMAKE_CURRENT_SOURCE_DIR}/.. ABSOLUTE)
file(GLOB CORE_SRC "${REPO}/pmor_core/*.cpp")
add_library(pmor_core STATIC ${CORE_SRC} ${REPO}/pmor_core/host/platform_host.cpp)
target_include_directories(pmor_core PUBLIC ${REPO}/pmor_core ${REPO} ${REPO}/pmor_core/third_party)
target_compile_definitions(pmor_core PUBLIC PMOR_HOST=1)
# the Max-side host headers + tests are used straight from the repo (max/, tests/); the old vendor/ snapshot (macbert/max 1e7f75f) is stale and no longer used
set(V ${REPO}/max)
set(SRC ${CMAKE_CURRENT_SOURCE_DIR}/src)
set(TST ${CMAKE_CURRENT_SOURCE_DIR}/tests)

find_package(Threads REQUIRED)

# ---- the engine (offline render + CDC host; JACK-less)
add_executable(pmor-engine src/pmor_engine.cpp)
target_include_directories(pmor-engine PRIVATE ${SRC} ${V})
target_link_libraries(pmor-engine pmor_core Threads::Threads)

# ---- simulated PMOR on a pty (the repo's firmware proto core + engines behind a pseudo-terminal)
add_executable(pmor_sim_pty tests/pmor_sim_pty.cpp)
target_include_directories(pmor_sim_pty PRIVATE ${TST})
target_link_libraries(pmor_sim_pty pmor_core util)

add_executable(test_engine_render tests/test_engine_render.cpp)
target_include_directories(test_engine_render PRIVATE ${SRC} ${REPO}/tests ${V})
target_link_libraries(test_engine_render pmor_core)
add_executable(f32stat ${REPO}/tests/f32stat.cpp)
add_library(scenario STATIC ${REPO}/tests/scenario.cpp)
target_include_directories(scenario PUBLIC ${REPO}/tests)
target_link_libraries(scenario pmor_core)
target_link_libraries(pmor-engine scenario)
target_link_libraries(test_engine_render scenario)

add_executable(test_cdc tests/test_cdc.cpp)
target_include_directories(test_cdc PRIVATE ${SRC} ${V})
target_link_libraries(test_cdc pmor_core Threads::Threads)

# ---- vendored Max-side tests (macbert/max sha in vendor/SOURCE.txt), built against THIS pmor_core
foreach(t test_hostclient test_notepad test_cache test_slotload test_compat test_recycle test_savepreset test_boottempo test_slotsync)
  add_executable(${t} ${REPO}/tests/${t}.cpp)
  target_include_directories(${t} PRIVATE ${REPO}/tests ${V})
  target_link_libraries(${t} pmor_core)
endforeach()

# ---- real-time shell (`pmor-engine run`): JACK stage + ALSA-seq pool reader + optional OSC. Linked into pmor-engine; offline commands never open them.
if(NEPTR_RT_DEPS)   # no -dev packages on this machine (gorcave): headers copied under ${NEPTR_RT_DEPS}/include, link the runtime .so directly
  set(RT_INC ${NEPTR_RT_DEPS}/include)
  set(RT_LIBS -l:libjack.so.0 -l:libasound.so.2 -l:liblo.so.7)
else()
  find_package(PkgConfig REQUIRED)
  pkg_check_modules(JACK REQUIRED jack)
  pkg_check_modules(ALSA REQUIRED alsa)
  pkg_check_modules(LO REQUIRED liblo)
  set(RT_INC ${JACK_INCLUDE_DIRS} ${ALSA_INCLUDE_DIRS} ${LO_INCLUDE_DIRS})
  set(RT_LIBS ${JACK_LIBRARIES} ${ALSA_LIBRARIES} ${LO_LIBRARIES})
endif()
target_include_directories(pmor-engine PRIVATE ${RT_INC})
target_link_libraries(pmor-engine ${RT_LIBS})

# ---- router tests (channel partition, two sources through one merged stream, neuralgrid contract)
add_executable(test_router tests/test_router.cpp)
target_include_directories(test_router PRIVATE ${SRC} ${V})
target_link_libraries(test_router pmor_core Threads::Threads)
target_compile_definitions(test_router PRIVATE NEPTR_FXMAP="${CMAKE_CURRENT_SOURCE_DIR}/data/fxmap.tsv")

# ---- REV gate, clock phase lock, state persistence (offline, real pmor_core)
foreach(t test_revgate test_clocklock test_state test_body test_control test_gate test_stutter_grid test_warp)
  add_executable(${t} tests/${t}.cpp)
  target_include_directories(${t} PRIVATE ${SRC} ${V})
  target_link_libraries(${t} pmor_core Threads::Threads)
endforeach()
target_compile_definitions(test_body PRIVATE NEPTR_FXMAP="${CMAKE_CURRENT_SOURCE_DIR}/data/fxmap.tsv")

# ---- FX / macro / synth-envelope audit driver (offline, real pmor_core; see FX_AUDIT.md)
add_executable(fx_audit tests/fx_audit.cpp)
target_include_directories(fx_audit PRIVATE ${SRC} ${V})
target_link_libraries(fx_audit pmor_core Threads::Threads)
target_compile_definitions(fx_audit PRIVATE NEPTR_FXMAP="${CMAKE_CURRENT_SOURCE_DIR}/data/fxmap.tsv")

# ---- presence against a real alsa-seq graph (run on twink, never on the live rig)
add_executable(test_presence tests/test_presence.cpp)
target_include_directories(test_presence PRIVATE ${SRC} ${V} ${RT_INC})
target_link_libraries(test_presence pmor_core Threads::Threads ${RT_LIBS})

# ---- control interface: unit test + a device-less server for end-to-end checks of web/server.py (tests/ctl_serve.cpp)
add_executable(ctl_serve tests/ctl_serve.cpp)
target_include_directories(ctl_serve PRIVATE ${SRC} ${V})
target_link_libraries(ctl_serve pmor_core Threads::Threads)

# ---- worst-case render cost at 256 frames (offline, run configuration; see tests/bench_rt.cpp, tests/bench_rt.sh)
add_executable(bench_rt tests/bench_rt.cpp)
target_include_directories(bench_rt PRIVATE ${SRC} ${V})
target_link_libraries(bench_rt pmor_core Threads::Threads)
target_compile_definitions(bench_rt PRIVATE NEPTR_FXMAP="${CMAKE_CURRENT_SOURCE_DIR}/data/fxmap.tsv")
