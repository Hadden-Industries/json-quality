// SPDX-License-Identifier: AGPL-3.0-only
// Both clients locate their own sibling and check the producer's digest
// before mapping code. Never resolve a private library through PATH or cwd.
#pragma once
#include "engine_api.hpp"
#include "engine_identity.hpp"
#include "failure.hpp"
#include "sha256.hpp"
#include <array>
#include <bit>
#include <filesystem>
#include <memory>
#include <string_view>
#include <type_traits>

#ifdef _WIN32
extern "C" IMAGE_DOS_HEADER __ImageBase;
#else
#include <cerrno>
#include <dlfcn.h>
#include <fcntl.h>
#include <sys/stat.h>
#endif

namespace engine_loader {
namespace fs = std::filesystem;
#ifdef _WIN32
inline fs::path modulePath(HMODULE module) {
  std::wstring name(32768, 0);
  const DWORD size = GetModuleFileNameW(module, name.data(), static_cast<DWORD>(name.size()));
  require(size && size < name.size(), "native-engine-module-path");
  name.resize(size);
  return fs::path(name);
}
struct CloseFile {
  void operator()(HANDLE file) const noexcept { CloseHandle(file); }
};
using File = std::unique_ptr<void, CloseFile>;
inline File openFile(const fs::path &path) {
  // Deny replacement or write while verifying and loading the same file.
  auto file = CreateFileW(path.c_str(), GENERIC_READ, FILE_SHARE_READ, nullptr, OPEN_EXISTING,
                          FILE_FLAG_OPEN_REPARSE_POINT, nullptr);
  require(file != INVALID_HANDLE_VALUE, "native-engine-open");
  return File(file);
}
inline BY_HANDLE_FILE_INFORMATION observed(HANDLE file) {
  BY_HANDLE_FILE_INFORMATION info{};
  require(GetFileType(file) == FILE_TYPE_DISK && GetFileInformationByHandle(file, &info) &&
              !(info.dwFileAttributes & (FILE_ATTRIBUTE_REPARSE_POINT | FILE_ATTRIBUTE_DIRECTORY)),
          "native-engine-file");
  return info;
}
inline bool same(const BY_HANDLE_FILE_INFORMATION &a, const BY_HANDLE_FILE_INFORMATION &b) {
  return a.dwVolumeSerialNumber == b.dwVolumeSerialNumber && a.nFileIndexLow == b.nFileIndexLow &&
         a.nFileIndexHigh == b.nFileIndexHigh;
}
struct Unload {
  void operator()(HMODULE module) const noexcept { FreeLibrary(module); }
};
using Module = std::unique_ptr<std::remove_pointer_t<HMODULE>, Unload>;
#else
struct File {
  int fd;
  explicit File(const fs::path &path)
      : fd(::open(path.c_str(), O_RDONLY | O_CLOEXEC | O_NOFOLLOW | O_NONBLOCK)) {
    require(fd >= 0, "native-engine-open");
  }
  File(const File &) = delete;
  File &operator=(const File &) = delete;
  ~File() { ::close(fd); }
};
inline struct stat observed(int fd) {
  struct stat result{};
  require(::fstat(fd, &result) == 0 && S_ISREG(result.st_mode), "native-engine-file");
  return result;
}
inline bool same(const struct stat &a, const struct stat &b) {
  return a.st_dev == b.st_dev && a.st_ino == b.st_ino && a.st_size == b.st_size &&
         a.st_mtim.tv_sec == b.st_mtim.tv_sec && a.st_mtim.tv_nsec == b.st_mtim.tv_nsec &&
         a.st_ctim.tv_sec == b.st_ctim.tv_sec && a.st_ctim.tv_nsec == b.st_ctim.tv_nsec;
}
struct Unload {
  void operator()(void *module) const noexcept { ::dlclose(module); }
};
using Module = std::unique_ptr<void, Unload>;
#endif

inline fs::path sibling() {
#ifdef _WIN32
  auto client = modulePath(reinterpret_cast<HMODULE>(&__ImageBase));
#elif defined(BUILDING_NODE_EXTENSION)
  static unsigned char anchor;
  Dl_info info{};
  require(dladdr(&anchor, &info) && info.dli_fname, "native-engine-module-path");
  fs::path client(info.dli_fname);
#else
  std::error_code error;
  auto client = fs::read_symlink("/proc/self/exe", error);
  require(!error, "native-engine-module-path");
#endif
  require(client.is_absolute(), "native-engine-module-path");
  return client.parent_path() / engineFileName;
}

inline void verify(const File &file) {
  Sha256 digest;
  std::array<unsigned char, 65536> bytes;
  std::uint64_t total = 0;
  while (true) {
#ifdef _WIN32
    DWORD n = 0;
    require(ReadFile(file.get(), bytes.data(), static_cast<DWORD>(bytes.size()), &n, nullptr) != 0,
            "native-engine-read");
#else
    const auto n = ::read(file.fd, bytes.data(), bytes.size());
    if (n < 0 && errno == EINTR)
      continue;
    require(n >= 0, "native-engine-read");
#endif
    if (!n)
      break;
    total += static_cast<std::uint64_t>(n);
    require(total <= engineByteLength, "native-engine-size");
    digest.update(std::span(bytes.data(), static_cast<std::size_t>(n)));
  }
  require(total == engineByteLength && Sha256::hex(digest.finish()) == engineSha256,
          "native-engine-identity");
}

// A session retains its library, even when the owning Node environment is
// shutting down. On Linux keep the descriptor alive until after dlclose so
// its /proc name cannot be recycled during a library lease.
class Library {
#ifndef _WIN32
  File file;
#endif
  Module module;
  const EngineApi *functions = nullptr;

public:
  Library()
#ifndef _WIN32
      : file(sibling())
#endif
  {
#ifdef _WIN32
    const auto path = sibling();
    const auto file = openFile(path);
    const auto before = observed(file.get());
    verify(file);
    module.reset(LoadLibraryExW(path.c_str(), nullptr, LOAD_LIBRARY_SEARCH_SYSTEM32));
    require(module != nullptr, "native-engine-load");
    const auto actual = openFile(modulePath(module.get()));
    require(same(before, observed(actual.get())), "native-engine-image");
    auto symbol = GetProcAddress(module.get(), engineEntryName);
#else
    const auto before = observed(file.fd);
    verify(file);
    require(same(before, observed(file.fd)), "native-engine-changed");
    const auto path = "/proc/self/fd/" + std::to_string(file.fd);
    module.reset(::dlopen(path.c_str(), RTLD_LOCAL | RTLD_NOW));
    require(module != nullptr, "native-engine-load");
    auto symbol = ::dlsym(module.get(), engineEntryName);
    Dl_info actual{};
    struct stat identity{};
    require(symbol && dladdr(symbol, &actual) && actual.dli_fname &&
                ::stat(actual.dli_fname, &identity) == 0 && same(before, identity) &&
                same(before, observed(file.fd)),
            "native-engine-image");
#endif
    require(symbol != nullptr, "native-engine-entry");
    functions = std::bit_cast<EngineEntry>(symbol)();
    require(functions && functions->sourceInputs &&
                std::string_view(functions->sourceInputs) == JSON_QUALITY_SOURCE_INPUTS_SHA256,
            "native-engine-cohort");
  }
  const EngineApi &api() const noexcept { return *functions; }
};
} // namespace engine_loader
