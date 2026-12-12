// SPDX-License-Identifier: AGPL-3.0-only
// One compilation of the checker and its private static libraries per platform.
// The framed host stays here so its standard streams and all frame allocations
// belong to the same runtime as the session.
#include "../core/engine_api.hpp"
#include "../core/session.hpp"
#include <algorithm>
#include <cstdio>
#ifdef _WIN32
#include <fcntl.h>
#include <io.h>
#endif
namespace {
ProtocolFrame readFrame() {
  unsigned char header[5];
  auto count = std::fread(header, 1, 5, stdin);
  require(count == 5, count == 0 && std::feof(stdin) ? "transport-eof" : "truncated-frame-header");
  std::uint32_t length = header[1] | std::uint32_t(header[2]) << 8 |
                         std::uint32_t(header[3]) << 16 | std::uint32_t(header[4]) << 24;
  require(length <= 65536, "frame-size");
  Bytes body(length);
  require(std::fread(body.data(), 1, length, stdin) == length, "truncated-frame-body");
  return {static_cast<char>(header[0]), std::move(body)};
}
void writeFrames(const std::vector<ProtocolFrame> &frames) {
  auto bytes = encodeFrames(frames);
  if (bytes.empty())
    return;
  require(std::fwrite(bytes.data(), 1, bytes.size(), stdout) == bytes.size() &&
              std::fflush(stdout) == 0,
          "transport-write");
}
int standalone(int argc, EngineArgument **argv) noexcept {
#ifdef _WIN32
  _setmode(_fileno(stdin), _O_BINARY);
  _setmode(_fileno(stdout), _O_BINARY);
#endif
  try {
    require(argc == 2, "scratch-path-argument");
#ifdef _WIN32
    CoreSession core(pathToUtf8(fs::path(argv[1])));
#else
    CoreSession core(argv[1]);
#endif
    writeFrames({jsonFrame(core.hello())});
    while (!core.closed) {
      auto frame = readFrame();
      writeFrames(core.exchange(frame.kind, frame.bytes));
    }
    return 0;
  } catch (const std::exception &error) {
    // Operational failure is never converted into a successful terminal.
    try {
      writeFrames({jsonFrame(
          {{"type", "operational-error"}, {"code", error.what()}, {"complete", false}}, 'E')});
    } catch (...) {
    }
    return 2;
  } catch (...) {
    return 2;
  }
}

void explain(EngineError *error, const char *message) noexcept {
  std::size_t i = 0;
  while (message[i] && i + 1 < sizeof error->message) {
    error->message[i] = message[i];
    ++i;
  }
  error->message[i] = 0;
  if (message[i]) {
    constexpr char fallback[] = "native-engine-error";
    std::copy_n(fallback, sizeof fallback, error->message);
  }
}

template <class Result, class Run>
Result guarded(EngineError *error, Result failure, Run run) noexcept {
  try {
    return run();
  } catch (const std::exception &exception) {
    explain(error, exception.what());
  } catch (...) {
    explain(error, "native-engine-error");
  }
  return failure;
}

void *createSession(const char *path, std::size_t length, EngineError *error) noexcept {
  return guarded<void *>(error, nullptr,
                         [&] { return new CoreSession(std::string(path, length)); });
}
void destroySession(void *session) noexcept { delete static_cast<CoreSession *>(session); }
bool releasable(void *session) noexcept {
  const auto &core = *static_cast<CoreSession *>(session);
  return core.closed || (!core.configured && !core.store);
}
void cancelSession(void *session) noexcept {
  static_cast<CoreSession *>(session)->cancelled.store(true);
}
bool hello(void *session, FrameSink sink, void *target, EngineError *error) noexcept {
  return guarded(error, false, [&] {
    auto bytes = encodeFrames({jsonFrame(static_cast<CoreSession *>(session)->hello())});
    require(sink(target, bytes.data(), bytes.size()), "native-frame-copy");
    return true;
  });
}

// Preserve the Node worker's bounded frame batches without transferring
// ownership of either the input buffer or the result allocation.
bool exchange(void *session, const unsigned char *input, std::size_t length, FrameSink sink,
              void *target, EngineError *error) noexcept {
  return guarded(error, false, [&] {
    auto &core = *static_cast<CoreSession *>(session);
    std::size_t offset = 0, total = 0;
    unsigned frames = 0;
    while (offset < length) {
      require(++frames <= 32 && length - offset >= 5, "batch-frame-boundary");
      auto header = input + offset;
      std::uint32_t size = header[1] | std::uint32_t(header[2]) << 8 |
                           std::uint32_t(header[3]) << 16 | std::uint32_t(header[4]) << 24;
      require(size <= 65536 && size <= length - offset - 5, "frame-buffer-length");
      auto output =
          encodeFrames(core.exchange(static_cast<char>(header[0]), std::span(header + 5, size)));
      total += output.size();
      require(total <= 131082, "batch-output-capacity");
      if (!output.empty())
        require(sink(target, output.data(), output.size()), "native-frame-copy");
      offset += 5 + size;
    }
    return true;
  });
}
constexpr EngineApi api{JSON_QUALITY_SOURCE_INPUTS_SHA256,
                        standalone,
                        createSession,
                        destroySession,
                        releasable,
                        cancelSession,
                        hello,
                        exchange};
} // namespace

#ifdef _WIN32
#define ENGINE_EXPORT __declspec(dllexport)
#else
#define ENGINE_EXPORT __attribute__((visibility("default")))
#endif
extern "C" ENGINE_EXPORT const EngineApi *json_quality_engine_v1() noexcept { return &api; }
