// SPDX-License-Identifier: AGPL-3.0-only
// The Node writer owns bytes and rename. These operations bind access metadata
// to regular-file identities without exposing ACLs as a JavaScript input format.
#include "../core/failure.hpp"
#include <cstdint>
#include <cstring>
#include <cerrno>
#include <filesystem>
#include <memory>
#include <node_api.h>
#include <stdexcept>
#include <string>
#include <string_view>
#include <system_error>
#include <utility>
#include <vector>

#if defined(_WIN32)
#include <windows.h>
#include <aclapi.h>
#else
#include <fcntl.h>
#include <linux/limits.h>
#include <sys/stat.h>
#include <sys/xattr.h>
#include <unistd.h>
#endif

namespace {
struct FileIdentity {
  std::uint64_t device;
  std::uint64_t inode;
  bool operator==(const FileIdentity &) const = default;
};

#if defined(_WIN32)
using FilePath = std::wstring;
struct HandleCloser {
  void operator()(void *handle) const { CloseHandle(handle); }
};
using Handle = std::unique_ptr<void, HandleCloser>;
struct SecurityDescriptorDeleter {
  void operator()(void *descriptor) const { LocalFree(descriptor); }
};
using SecurityDescriptor = std::unique_ptr<void, SecurityDescriptorDeleter>;

void checkWindows(DWORD result, const char *operation) {
  if (result != ERROR_SUCCESS)
    throw std::system_error(static_cast<int>(result), std::system_category(), operation);
}

Handle openAccessFile(const FilePath &path, DWORD access,
                      DWORD sharing = FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE) {
  const auto handle = CreateFileW(path.c_str(), access, sharing,
                                  nullptr, OPEN_EXISTING, FILE_FLAG_OPEN_REPARSE_POINT, nullptr);
  if (handle == INVALID_HANDLE_VALUE)
    checkWindows(GetLastError(), "Open file for access metadata");
  return Handle(handle);
}

FileIdentity regularIdentity(HANDLE file, bool stage = false) {
  BY_HANDLE_FILE_INFORMATION info{};
  if (!GetFileInformationByHandle(file, &info))
    checkWindows(GetLastError(), "Read file identity");
  require(GetFileType(file) == FILE_TYPE_DISK &&
              !(info.dwFileAttributes & (FILE_ATTRIBUTE_DIRECTORY | FILE_ATTRIBUTE_REPARSE_POINT |
                                         FILE_ATTRIBUTE_ENCRYPTED | FILE_ATTRIBUTE_OFFLINE |
                                         FILE_ATTRIBUTE_READONLY)),
          "Cannot preserve access metadata for this Windows file.");
  require(!stage || info.nNumberOfLinks == 1, "Replacement stage has an unexpected link.");
  return {info.dwVolumeSerialNumber,
          (std::uint64_t(info.nFileIndexHigh) << 32) | info.nFileIndexLow};
}

struct FileAccess {
  SecurityDescriptor descriptor;
  PSID owner = nullptr, group = nullptr;
  PACL dacl = nullptr;
  SECURITY_DESCRIPTOR_CONTROL control = 0;
};

FileAccess readAccess(HANDLE file) {
  // Win32 exposes flow/access constraints separately from the discretionary ACL.
  // The rewrite contract has no representation for explicit mandatory policy.
  constexpr SECURITY_INFORMATION accessRestrictions =
      LABEL_SECURITY_INFORMATION | ATTRIBUTE_SECURITY_INFORMATION | SCOPE_SECURITY_INFORMATION |
      PROCESS_TRUST_LABEL_SECURITY_INFORMATION | ACCESS_FILTER_SECURITY_INFORMATION;
  FileAccess result;
  PACL restrictions = nullptr;
  PSECURITY_DESCRIPTOR raw = nullptr;
  const auto status = GetSecurityInfo(file, SE_FILE_OBJECT,
                                      OWNER_SECURITY_INFORMATION | GROUP_SECURITY_INFORMATION |
                                          DACL_SECURITY_INFORMATION | accessRestrictions,
                                      &result.owner, &result.group, &result.dacl, &restrictions,
                                      &raw);
  result.descriptor.reset(raw);
  checkWindows(status, "Read Windows access metadata");
  DWORD revision = 0;
  require(GetSecurityDescriptorControl(raw, &result.control, &revision) && result.owner &&
              IsValidSid(result.owner) && result.group && IsValidSid(result.group) &&
              result.dacl && IsValidAcl(result.dacl) &&
              (!restrictions || restrictions->AceCount == 0),
          "Windows access metadata cannot be preserved.");
  return result;
}

bool equalAces(PACL left, PACL right) {
  if (left->AceCount != right->AceCount)
    return false;
  for (DWORD index = 0; index < left->AceCount; ++index) {
    void *a = nullptr, *b = nullptr;
    require(GetAce(left, index, &a) && GetAce(right, index, &b), "Read Windows access rule");
    const auto aSize = static_cast<ACE_HEADER *>(a)->AceSize;
    if (aSize != static_cast<ACE_HEADER *>(b)->AceSize || std::memcmp(a, b, aSize) != 0)
      return false;
  }
  return true;
}

bool sameAccess(const FileAccess &left, const FileAccess &right) {
  constexpr auto inheritance = SE_DACL_PROTECTED | SE_DACL_AUTO_INHERITED;
  return EqualSid(left.owner, right.owner) && EqualSid(left.group, right.group) &&
         (left.control & inheritance) == (right.control & inheritance) &&
         equalAces(left.dacl, right.dacl);
}

void qualifyFilesystem(HANDLE file) {
  DWORD flags = 0;
  wchar_t name[16]{};
  if (!GetVolumeInformationByHandleW(file, nullptr, 0, nullptr, nullptr, &flags, name, 16))
    checkWindows(GetLastError(), "Identify filesystem for access metadata");
  require((flags & FILE_PERSISTENT_ACLS) && std::wstring(name) == L"NTFS",
          "Rewriting with Windows access metadata requires NTFS.");
}

FileIdentity createPrivateStage(const FilePath &path) {
  HANDLE rawToken = nullptr;
  if (!OpenThreadToken(GetCurrentThread(), TOKEN_QUERY, TRUE, &rawToken)) {
    const auto error = GetLastError();
    if (error != ERROR_NO_TOKEN)
      checkWindows(error, "Read staging identity");
    if (!OpenProcessToken(GetCurrentProcess(), TOKEN_QUERY, &rawToken))
      checkWindows(GetLastError(), "Read staging identity");
  }
  Handle token(rawToken);
  DWORD length = 0;
  if (GetTokenInformation(token.get(), TokenUser, nullptr, 0, &length) ||
      GetLastError() != ERROR_INSUFFICIENT_BUFFER)
    throw std::runtime_error("Determine staging identity size.");
  std::vector<unsigned char> user(length);
  if (!GetTokenInformation(token.get(), TokenUser, user.data(), length, &length))
    checkWindows(GetLastError(), "Read staging identity");
  const auto sid = reinterpret_cast<const TOKEN_USER *>(user.data())->User.Sid;

  SECURITY_DESCRIPTOR descriptor{};
  std::vector<unsigned char> storage(sizeof(ACL) + sizeof(ACCESS_ALLOWED_ACE) - sizeof(DWORD) +
                                     GetLengthSid(sid));
  const auto acl = reinterpret_cast<PACL>(storage.data());
  if (!InitializeSecurityDescriptor(&descriptor, SECURITY_DESCRIPTOR_REVISION) ||
      !InitializeAcl(acl, static_cast<DWORD>(storage.size()), ACL_REVISION) ||
      !AddAccessAllowedAce(acl, ACL_REVISION, FILE_ALL_ACCESS, sid) ||
      !SetSecurityDescriptorOwner(&descriptor, sid, FALSE) ||
      !SetSecurityDescriptorDacl(&descriptor, TRUE, acl, FALSE) ||
      !SetSecurityDescriptorControl(&descriptor, SE_DACL_PROTECTED, SE_DACL_PROTECTED))
    checkWindows(GetLastError(), "Build private staging access policy");

  SECURITY_ATTRIBUTES attributes{sizeof(SECURITY_ATTRIBUTES), &descriptor, FALSE};
  const auto raw = CreateFileW(path.c_str(), READ_CONTROL | DELETE | FILE_READ_ATTRIBUTES,
                               FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE, &attributes,
                               CREATE_NEW, FILE_ATTRIBUTE_NORMAL, nullptr);
  if (raw == INVALID_HANDLE_VALUE)
    checkWindows(GetLastError(), "Create private replacement stage");
  Handle stage(raw);
  try {
    const auto identity = regularIdentity(stage.get(), true);
    const auto actual = readAccess(stage.get());
    require(EqualSid(actual.owner, sid) && (actual.control & SE_DACL_PROTECTED) &&
                equalAces(actual.dacl, acl),
            "Replacement stage did not receive its private access policy.");
    return identity;
  } catch (...) {
    FILE_DISPOSITION_INFO remove{TRUE};
    if (!SetFileInformationByHandle(stage.get(), FileDispositionInfo, &remove, sizeof(remove)))
      checkWindows(GetLastError(), "Remove unqualified empty replacement stage");
    throw;
  }
}

void applyAccess(const FilePath &path, FileIdentity expected, const FileAccess &source) {
  // Inheritance can change when Windows installs a DACL. Exclude data opens
  // until the readback proves this stage has exactly the intended access.
  constexpr DWORD permissions = GENERIC_READ | GENERIC_WRITE | WRITE_DAC | DELETE;
  auto stage = openAccessFile(path, permissions, 0);
  require(regularIdentity(stage.get(), true) == expected, "Replacement stage identity changed.");
  const auto before = readAccess(stage.get());
  PSID owner = EqualSid(before.owner, source.owner) ? nullptr : source.owner;
  PSID group = EqualSid(before.group, source.group) ? nullptr : source.group;
  SECURITY_INFORMATION changes = DACL_SECURITY_INFORMATION;
  if (owner || group) {
    stage.reset();
    stage = openAccessFile(path, permissions | WRITE_OWNER, 0);
    require(regularIdentity(stage.get(), true) == expected, "Replacement stage identity changed.");
    if (owner)
      changes |= OWNER_SECURITY_INFORMATION;
    if (group)
      changes |= GROUP_SECURITY_INFORMATION;
  }
  try {
    if (!(source.control & (SE_DACL_PROTECTED | SE_DACL_AUTO_INHERITED))) {
      // SetSecurityInfo would convert a legacy DACL to automatic inheritance.
      // Apply the captured descriptor directly to this exclusive file handle.
      if (!SetKernelObjectSecurity(stage.get(), changes, source.descriptor.get()))
        checkWindows(GetLastError(), "Apply replacement access metadata");
    } else {
      changes |= (source.control & SE_DACL_PROTECTED) ? PROTECTED_DACL_SECURITY_INFORMATION
                                                    : UNPROTECTED_DACL_SECURITY_INFORMATION;
      checkWindows(SetSecurityInfo(stage.get(), SE_FILE_OBJECT, changes, owner, group,
                                   source.dacl, nullptr),
                   "Apply replacement access metadata");
    }
    require(sameAccess(readAccess(stage.get()), source), "Replacement access metadata differs.");
  } catch (...) {
    FILE_DISPOSITION_INFO remove{TRUE};
    if (!SetFileInformationByHandle(stage.get(), FileDispositionInfo, &remove, sizeof(remove))) {
      // If the filesystem refuses removal, clear the generated bytes before
      // releasing the exclusive handle on an unverified access policy.
      LARGE_INTEGER start{};
      if (!SetFilePointerEx(stage.get(), start, nullptr, FILE_BEGIN) || !SetEndOfFile(stage.get()))
        checkWindows(GetLastError(), "Discard replacement with unverified access");
    }
    throw;
  }
}

FileAccess accessAt(const FilePath &path, FileIdentity expected) {
  const auto file = openAccessFile(path, READ_CONTROL | FILE_READ_ATTRIBUTES);
  require(regularIdentity(file.get()) == expected, "Source file identity changed.");
  qualifyFilesystem(file.get());
  return readAccess(file.get());
}

void requireStageAccess(const FilePath &path) {
  // An existing readable destination does not prove that the caller can
  // create a sibling on NTFS. Ask for the actual directory right without
  // creating an entry or changing the directory observation.
  auto parent = std::filesystem::path(path).parent_path().native();
  if (!parent.empty() && parent.back() == L':')
    parent += L'\\';
  const auto directory = CreateFileW(
      parent.c_str(), FILE_ADD_FILE, FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE,
      nullptr, OPEN_EXISTING, FILE_FLAG_BACKUP_SEMANTICS | FILE_FLAG_OPEN_REPARSE_POINT, nullptr);
  if (directory == INVALID_HANDLE_VALUE)
    checkWindows(GetLastError(), "Check replacement directory access");
  const Handle owner(directory);
  openAccessFile(path, DELETE);
}
#else
using FilePath = std::string;
constexpr char accessAcl[] = "system.posix_acl_access";

class Handle {
  int descriptor;

public:
  explicit Handle(int fd) : descriptor(fd) {}
  ~Handle() { ::close(descriptor); }
  Handle(const Handle &) = delete;
  Handle &operator=(const Handle &) = delete;
  int get() const { return descriptor; }
};

void checkLinux(int result, const char *operation) {
  if (result < 0)
    throw std::system_error(errno, std::generic_category(), operation);
}

Handle openAccessFile(const FilePath &path) {
  const int fd = ::open(path.c_str(), O_RDONLY | O_CLOEXEC | O_NOFOLLOW | O_NONBLOCK);
  checkLinux(fd, "Open file for access metadata");
  return Handle(fd);
}

struct stat regularStat(int file, bool stage = false) {
  struct stat info{};
  checkLinux(::fstat(file, &info), "Read file identity");
  require(S_ISREG(info.st_mode), "Expected regular file for access metadata.");
  require(!stage || info.st_nlink == 1, "Replacement stage has an unexpected link.");
  require(!(info.st_mode & (S_ISUID | S_ISGID | S_ISVTX)),
          "Cannot preserve special permission bits during replacement.");
  return info;
}

FileIdentity fileIdentity(const struct stat &info) { return {info.st_dev, info.st_ino}; }

struct FileAccess {
  uid_t owner;
  gid_t group;
  mode_t mode;
  std::vector<char> acl;
};

bool sameAccess(const FileAccess &left, const FileAccess &right) {
  return left.owner == right.owner && left.group == right.group && left.mode == right.mode &&
         left.acl == right.acl;
}

void requireSupportedAttributes(int file) {
  // Refuse an access mechanism outside the POSIX ACL contract, including
  // capability and mandatory-access labels. Ordinary user attributes are separate.
  const auto size = ::flistxattr(file, nullptr, 0);
  checkLinux(static_cast<int>(size), "List Linux access attributes");
  if (!size)
    return;
  require(size <= XATTR_LIST_MAX, "Linux access attribute inventory exceeds the kernel limit.");
  std::vector<char> names(static_cast<std::size_t>(size));
  const auto length = ::flistxattr(file, names.data(), names.size());
  checkLinux(static_cast<int>(length), "List Linux access attributes");
  for (std::size_t offset = 0; offset < static_cast<std::size_t>(length);) {
    const auto end = static_cast<const char *>(
        std::memchr(names.data() + offset, 0, static_cast<std::size_t>(length) - offset));
    require(end != nullptr, "Invalid Linux access attribute inventory.");
    const std::string_view name(names.data() + offset, end);
    require(name == accessAcl || (name.starts_with("user.") && name != "user.NTACL"),
            "An unsupported Linux access attribute prevents replacement.");
    offset += name.size() + 1;
  }
}

FileAccess readAccess(int file, const struct stat &info) {
  requireSupportedAttributes(file);
  const auto length = ::fgetxattr(file, accessAcl, nullptr, 0);
  FileAccess result{info.st_uid, info.st_gid, info.st_mode & 0777, {}};
  if (length < 0 && errno == ENODATA)
    return result;
  checkLinux(static_cast<int>(length), "Read POSIX access ACL");
  require(length > 0 && length <= XATTR_SIZE_MAX, "Invalid POSIX access ACL size.");
  result.acl.resize(static_cast<std::size_t>(length));
  const auto actual = ::fgetxattr(file, accessAcl, result.acl.data(), result.acl.size());
  checkLinux(static_cast<int>(actual), "Read POSIX access ACL");
  require(actual == length, "POSIX access ACL changed while being read.");
  return result;
}

void removeStageAcl(int file) {
  const auto result = ::fremovexattr(file, accessAcl);
  if (result < 0 && errno != ENODATA)
    checkLinux(result, "Remove inherited replacement ACL");
}

FileIdentity createPrivateStage(const FilePath &path) {
  const int fd = ::open(path.c_str(), O_CREAT | O_EXCL | O_RDWR | O_CLOEXEC | O_NOFOLLOW, 0600);
  checkLinux(fd, "Create private replacement stage");
  Handle stage(fd);
  try {
    const auto info = regularStat(stage.get(), true);
    require(info.st_uid == ::geteuid() && !(info.st_mode & 0077),
            "Replacement stage did not receive its private access policy.");
    removeStageAcl(stage.get());
    checkLinux(::fchmod(stage.get(), 0600), "Set private replacement mode");
    const auto access = readAccess(stage.get(), regularStat(stage.get(), true));
    require(access.mode == 0600 && access.acl.empty(),
            "Replacement stage did not receive its private access policy.");
    return fileIdentity(info);
  } catch (...) {
    checkLinux(::unlink(path.c_str()), "Remove unqualified empty replacement stage");
    throw;
  }
}

void applyAccess(const FilePath &path, FileIdentity expected, const FileAccess &source) {
  const auto stage = openAccessFile(path);
  const auto before = regularStat(stage.get(), true);
  require(fileIdentity(before) == expected, "Replacement stage identity changed.");
  if (before.st_uid != source.owner || before.st_gid != source.group) {
    // Until the final ACL or mode is set, changing the owner must grant no read
    // access to the newly assigned principal on the staging name.
    checkLinux(::fchmod(stage.get(), 0), "Restrict stage during ownership change");
    checkLinux(::fchown(stage.get(), source.owner, source.group), "Preserve replacement ownership");
  }
  if (source.acl.empty()) {
    removeStageAcl(stage.get());
    checkLinux(::fchmod(stage.get(), source.mode), "Preserve replacement mode");
  } else {
    // Applying the ACL also updates the mode's owner, mask, and other bits.
    checkLinux(::fsetxattr(stage.get(), accessAcl, source.acl.data(), source.acl.size(), 0),
               "Preserve replacement POSIX access ACL");
  }
  require(sameAccess(readAccess(stage.get(), regularStat(stage.get(), true)), source),
          "Replacement access metadata differs.");
}

FileAccess accessAt(const FilePath &path, FileIdentity expected) {
  const auto file = openAccessFile(path);
  const auto info = regularStat(file.get());
  require(fileIdentity(info) == expected, "Source file identity changed.");
  return readAccess(file.get(), info);
}

void requireStageAccess(const FilePath &path) {
  // Use effective credentials and the filesystem's ACL decision. Replacing
  // a regular file needs write and search access on the containing directory.
  const auto parent = std::filesystem::path(path).parent_path();
  checkLinux(::faccessat(AT_FDCWD, parent.c_str(), W_OK | X_OK, AT_EACCESS),
             "Check replacement directory access");
}
#endif

static char accessIdentity;
const napi_type_tag accessTag{
    static_cast<std::uint64_t>(reinterpret_cast<std::uintptr_t>(&accessIdentity)),
    0x19a21149795599b1ULL};

void checked(napi_status status) { require(status == napi_ok, "Invalid replacement access request."); }

FilePath getPath(napi_env env, napi_value value) {
  std::size_t length = 0;
#if defined(_WIN32)
  checked(napi_get_value_string_utf16(env, value, nullptr, 0, &length));
  std::u16string path(length + 1, 0);
  checked(napi_get_value_string_utf16(env, value, path.data(), path.size(), &length));
#else
  checked(napi_get_value_string_utf8(env, value, nullptr, 0, &length));
  std::string path(length + 1, 0);
  checked(napi_get_value_string_utf8(env, value, path.data(), path.size(), &length));
#endif
  path.resize(length);
  require(!path.empty() && path.find(decltype(path)::value_type{}) == decltype(path)::npos,
          "Invalid replacement security path.");
#if defined(_WIN32)
  return {path.begin(), path.end()};
#else
  return path;
#endif
}

std::uint64_t getIdentityPart(napi_env env, napi_value value) {
  std::uint64_t number = 0;
  bool lossless = false;
  checked(napi_get_value_bigint_uint64(env, value, &number, &lossless));
  require(lossless, "Invalid replacement file identity.");
  return number;
}

napi_value snapshot(napi_env env, napi_callback_info info) {
  try {
    std::size_t argc = 4;
    napi_value args[4], result;
    checked(napi_get_cb_info(env, info, &argc, args, nullptr, nullptr));
    require(argc == 4, "Expected path, descriptor identity and retention choice.");
    bool retain = false;
    checked(napi_get_value_bool(env, args[3], &retain));
    const auto path = getPath(env, args[0]);
    auto access = accessAt(path, {getIdentityPart(env, args[1]), getIdentityPart(env, args[2])});
    requireStageAccess(path);
    if (!retain) {
      checked(napi_get_undefined(env, &result));
      return result;
    }
    auto retained = std::make_unique<FileAccess>(std::move(access));
    checked(napi_create_object(env, &result));
    checked(napi_type_tag_object(env, result, &accessTag));
    checked(napi_wrap(
        env, result, retained.get(),
        [](napi_env, void *data, void *) { delete static_cast<FileAccess *>(data); }, nullptr, nullptr));
    retained.release();
    return result;
  } catch (const std::exception &error) {
    napi_throw_error(env, nullptr, error.what());
    return nullptr;
  }
}

napi_value createStage(napi_env env, napi_callback_info info) {
  try {
    std::size_t argc = 1;
    napi_value argument, result, device, inode;
    checked(napi_get_cb_info(env, info, &argc, &argument, nullptr, nullptr));
    require(argc == 1, "Expected private staging path.");
    const auto path = getPath(env, argument);
    checked(napi_create_object(env, &result));
    const auto identity = createPrivateStage(path);
    checked(napi_create_bigint_uint64(env, identity.device, &device));
    checked(napi_create_bigint_uint64(env, identity.inode, &inode));
    checked(napi_set_named_property(env, result, "dev", device));
    checked(napi_set_named_property(env, result, "ino", inode));
    return result;
  } catch (const std::exception &error) {
    napi_throw_error(env, nullptr, error.what());
    return nullptr;
  }
}

void checkSnapshot(napi_env env, napi_value value) {
  bool matches = false;
  checked(napi_check_object_type_tag(env, value, &accessTag, &matches));
  require(matches, "Expected access metadata from the loaded component.");
}

napi_value releaseSnapshot(napi_env env, napi_callback_info info) {
  try {
    std::size_t argc = 1;
    napi_value argument, result;
    checked(napi_get_cb_info(env, info, &argc, &argument, nullptr, nullptr));
    require(argc == 1, "Expected retained replacement access metadata.");
    checkSnapshot(env, argument);
    void *opaque = nullptr;
    checked(napi_remove_wrap(env, argument, &opaque));
    delete static_cast<FileAccess *>(opaque);
    checked(napi_get_undefined(env, &result));
    return result;
  } catch (const std::exception &error) {
    napi_throw_error(env, nullptr, error.what());
    return nullptr;
  }
}

template <bool Apply> napi_value useSnapshot(napi_env env, napi_callback_info info) {
  try {
    std::size_t argc = 4;
    napi_value args[4], result;
    checked(napi_get_cb_info(env, info, &argc, args, nullptr, nullptr));
    require(argc == 4, "Expected path, descriptor identity and access metadata.");
    checkSnapshot(env, args[3]);
    void *opaque = nullptr;
    checked(napi_unwrap(env, args[3], &opaque));
    require(opaque != nullptr, "Expected access metadata from the loaded component.");
    const auto &expected = *static_cast<const FileAccess *>(opaque);
    const auto path = getPath(env, args[0]);
    const FileIdentity identity{getIdentityPart(env, args[1]), getIdentityPart(env, args[2])};
    if constexpr (Apply)
      applyAccess(path, identity, expected);
    else
      require(sameAccess(accessAt(path, identity), expected), "Source access metadata changed.");
    checked(napi_get_undefined(env, &result));
    return result;
  } catch (const std::exception &error) {
    napi_throw_error(env, nullptr, error.what());
    return nullptr;
  }
}
} // namespace

napi_status defineRewriteAccess(napi_env env, napi_value exports) {
  napi_property_descriptor properties[] = {
      {"observeRewriteAccess", nullptr, snapshot, nullptr, nullptr, nullptr, napi_default, nullptr},
      {"createPrivateRewriteStage", nullptr, createStage, nullptr, nullptr, nullptr, napi_default,
       nullptr},
      {"applyRewriteAccess", nullptr, useSnapshot<true>, nullptr, nullptr, nullptr, napi_default,
       nullptr},
      {"verifyRewriteAccess", nullptr, useSnapshot<false>, nullptr, nullptr, nullptr, napi_default,
       nullptr},
      {"releaseRewriteAccess", nullptr, releaseSnapshot, nullptr, nullptr, nullptr, napi_default,
       nullptr}};
  return napi_define_properties(env, exports, sizeof(properties) / sizeof(properties[0]),
                                properties);
}
