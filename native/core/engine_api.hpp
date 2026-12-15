// SPDX-License-Identifier: AGPL-3.0-only
// Private ABI between the two package-owned clients and their matching engine.
// All pointers are borrowed for a call except the opaque session. The engine
// allocates and frees that session. No C++ exception, container or CRT object
// crosses the boundary. A sink must consume the bytes before it returns.
#pragma once
#include <cstddef>

#ifdef _WIN32
using EngineArgument = wchar_t;
#else
using EngineArgument = char;
#endif

struct EngineError {
  char message[512];
};
using FrameSink = bool (*)(void *, const unsigned char *, std::size_t) noexcept;

struct EngineApi {
  const char *sourceInputs;
  int (*standalone)(int, EngineArgument **) noexcept;
  void *(*create)(const char *, std::size_t, EngineError *) noexcept;
  void (*destroy)(void *) noexcept;
  bool (*releasable)(void *) noexcept;
  void (*cancel)(void *) noexcept;
  bool (*hello)(void *, FrameSink, void *, EngineError *) noexcept;
  bool (*exchange)(void *, const unsigned char *, std::size_t, FrameSink, void *,
                   EngineError *) noexcept;
};
using EngineEntry = const EngineApi *(*)() noexcept;
inline constexpr char engineEntryName[] = "json_quality_engine_v1";
