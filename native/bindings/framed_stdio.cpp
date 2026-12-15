// SPDX-License-Identifier: AGPL-3.0-only
// Direct, Node-free protocol 5 host. The engine owns its framed stdio loop.
#include "../core/engine_library.hpp"
#include <cstdio>

#ifdef _WIN32
int wmain(int argc, wchar_t **argv) {
#else
int main(int argc, char **argv) {
#endif
  try {
    engine_loader::Library library;
    return library.api().standalone(argc, argv);
  } catch (const std::exception &error) {
    std::fprintf(stderr, "%s\n", error.what());
    return 2;
  }
}
