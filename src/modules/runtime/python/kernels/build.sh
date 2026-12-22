#!/usr/bin/env bash
# Needs clang and wasm-ld (LLVM 17 or newer). Writes public/py/kernels.wasm and public/py/kernels-fma.wasm.
set -e
cd "$(dirname "$0")"
out=../../../../../public/py
flags=(--target=wasm32 -O3 -fno-math-errno -ffp-contract=off -msimd128 -mbulk-memory -mmutable-globals -fPIC -nostdlib -fvisibility=hidden)
link=(-Wl,--no-entry -Wl,--import-memory -Wl,--experimental-pic -Wl,-shared -Wl,--strip-all)
clang "${flags[@]}" "${link[@]}" -o $out/kernels.wasm kernels.c
clang "${flags[@]}" -mrelaxed-simd -DRELAXED "${link[@]}" -o $out/kernels-fma.wasm kernels.c
ls -l $out/*.wasm
