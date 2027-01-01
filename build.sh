#!/usr/bin/env bash
# Builds dist/clangd.js and dist/clangd.wasm from the versions in versions.env.
# Requires Linux, git, curl, python3, cmake, ninja and a host C++ compiler.
set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")"
root="$PWD"
source versions.env

mkdir -p build dist
cd build

llvm="$PWD/llvm-project-$LLVM_VERSION"
emsdk="$PWD/emsdk-$EMSDK_VERSION"
sysroot="$PWD/wasi-sysroot-$WASI_SDK_VERSION+m"
native="$PWD/native"
wasm="$PWD/wasm"
include="$PWD/include"
resource_dir="/usr/lib/clang/${LLVM_VERSION%%.*}"

if [[ ! -d "$emsdk" ]]; then
  git clone --depth 1 --branch "$EMSDK_VERSION" \
    https://github.com/emscripten-core/emsdk.git "$emsdk"
fi
"$emsdk/emsdk" install "$EMSDK_VERSION"
"$emsdk/emsdk" activate "$EMSDK_VERSION"
source "$emsdk/emsdk_env.sh"

if [[ ! -d "$sysroot" ]]; then
  curl -fsSL "https://github.com/WebAssembly/wasi-sdk/releases/download/wasi-sdk-${WASI_SDK_VERSION%%.*}/wasi-sysroot-$WASI_SDK_VERSION+m.tar.gz" | tar -xz
fi

if [[ ! -d "$llvm" ]]; then
  git clone --depth 1 --branch "llvmorg-$LLVM_VERSION" \
    https://github.com/llvm/llvm-project.git "$llvm"
  git -C "$llvm" apply "$root/wait-stdin.patch"
fi

cmake -G Ninja -S "$llvm/llvm" -B "$native" \
  -DCMAKE_BUILD_TYPE=Release \
  -DLLVM_ENABLE_PROJECTS="clang;clang-tools-extra" \
  -DLLVM_TARGETS_TO_BUILD=WebAssembly \
  -DLLVM_INCLUDE_TESTS=OFF \
  -DLLVM_INCLUDE_EXAMPLES=OFF \
  -DLLVM_INCLUDE_BENCHMARKS=OFF
cmake --build "$native" --target \
  llvm-tblgen clang-tblgen clang-tidy-confusable-chars-gen clang-resource-headers

rm -rf "$include"
mkdir "$include"
cp -r "$sysroot/include" "$include/wasm32-wasip1"
mv "$include/wasm32-wasip1/c++" "$include/c++"
rm -r "$include"/wasm32-wasip1/wasm32-*
cp -r "$sysroot/include/wasm32-wasip1/." "$include/wasm32-wasip1"

link_flags=(
  -pthread
  "-sPTHREAD_POOL_SIZE='Math.max(navigator.hardwareConcurrency,8)'"
  -sJSPI
  -sENVIRONMENT=worker
  -sMODULARIZE
  -sEXPORT_ES6
  "-sEXPORTED_RUNTIME_METHODS=FS,callMain"
  -sNO_INVOKE_RUN
  -sEXIT_RUNTIME
  -sINITIAL_MEMORY=2GB
  -sALLOW_MEMORY_GROWTH
  -sMAXIMUM_MEMORY=4GB
  -sSTACK_SIZE=256kB
  "--embed-file=$include@/usr/include"
  "--embed-file=$native/lib/clang/${LLVM_VERSION%%.*}/include@$resource_dir/include"
)

emcmake cmake -G Ninja -S "$llvm/llvm" -B "$wasm" \
  -DCMAKE_BUILD_TYPE=MinSizeRel \
  -DCMAKE_CXX_FLAGS="-pthread -Dwait4=__syscall_wait4" \
  -DCMAKE_EXE_LINKER_FLAGS="${link_flags[*]}" \
  -DDEFAULT_SYSROOT=/usr \
  -DCLANG_RESOURCE_DIR="$resource_dir" \
  -DLLVM_TARGET_ARCH=wasm32-emscripten \
  -DLLVM_DEFAULT_TARGET_TRIPLE=wasm32-wasip1 \
  -DLLVM_TARGETS_TO_BUILD=WebAssembly \
  -DLLVM_ENABLE_PROJECTS="clang;clang-tools-extra" \
  -DLLVM_TABLEGEN="$native/bin/llvm-tblgen" \
  -DCLANG_TABLEGEN="$native/bin/clang-tblgen" \
  -DCLANG_TIDY_CONFUSABLE_CHARS_GEN="$native/bin/clang-tidy-confusable-chars-gen" \
  -DLLVM_BUILD_STATIC=ON \
  -DLLVM_INCLUDE_EXAMPLES=OFF \
  -DLLVM_INCLUDE_TESTS=OFF \
  -DLLVM_INCLUDE_BENCHMARKS=OFF \
  -DLLVM_ENABLE_BACKTRACES=OFF \
  -DLLVM_ENABLE_UNWIND_TABLES=OFF \
  -DLLVM_ENABLE_CRASH_OVERRIDES=OFF \
  -DLLVM_ENABLE_PIC=OFF \
  -DLLVM_ENABLE_ZLIB=OFF \
  -DLLVM_ENABLE_ZSTD=OFF \
  -DLLVM_ENABLE_LIBXML2=OFF \
  -DCLANG_ENABLE_STATIC_ANALYZER=OFF \
  -DCLANG_ENABLE_OBJC_REWRITER=OFF
cmake --build "$wasm" --target clangd

cp "$wasm/bin/clangd.js" "$wasm/bin/clangd.wasm" "$root/dist/"
cd "$root/dist"
sha256sum clangd.js clangd.wasm | tee SHA256SUMS
