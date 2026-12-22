;; Guesses for one row of an interp-2x pass, four voxels at a time.
;; Same whole-number result as `guess` in interp.ts, which is the reference.
;;
;; Memory: seven i32 weights at 0, seven i32 neighbour offsets in bytes at 32.
;; $p     address of the first voxel of the row; the row steps by two voxels
;; $count voxels to guess, rounded up to a multiple of four
;; $out   address for the i32 guesses
;;
;; Rebuild: npx --package wabt wat2wasm interp.wat, then base64 into
;; interpWasm.ts.
(module
  (import "env" "memory" (memory 1))
  (func (export "guessRow") (param $p i32) (param $count i32) (param $out i32)
    (local $sum v128)
    (local $w0 v128) (local $a0 i32) (local $b0 i32)
    (local $w1 v128) (local $a1 i32) (local $b1 i32)
    (local $w2 v128) (local $a2 i32) (local $b2 i32)
    (local $w3 v128) (local $a3 i32) (local $b3 i32)
    (local $w4 v128) (local $a4 i32) (local $b4 i32)
    (local $w5 v128) (local $a5 i32) (local $b5 i32)
    (local $w6 v128) (local $a6 i32) (local $b6 i32)
    (local.set $w0 (v128.load32_splat offset=0 (i32.const 0)))
    (local.set $a0 (i32.add (local.get $p) (i32.load offset=32 (i32.const 0))))
    (local.set $b0 (i32.sub (local.get $p) (i32.load offset=32 (i32.const 0))))
    (local.set $w1 (v128.load32_splat offset=4 (i32.const 0)))
    (local.set $a1 (i32.add (local.get $p) (i32.load offset=36 (i32.const 0))))
    (local.set $b1 (i32.sub (local.get $p) (i32.load offset=36 (i32.const 0))))
    (local.set $w2 (v128.load32_splat offset=8 (i32.const 0)))
    (local.set $a2 (i32.add (local.get $p) (i32.load offset=40 (i32.const 0))))
    (local.set $b2 (i32.sub (local.get $p) (i32.load offset=40 (i32.const 0))))
    (local.set $w3 (v128.load32_splat offset=12 (i32.const 0)))
    (local.set $a3 (i32.add (local.get $p) (i32.load offset=44 (i32.const 0))))
    (local.set $b3 (i32.sub (local.get $p) (i32.load offset=44 (i32.const 0))))
    (local.set $w4 (v128.load32_splat offset=16 (i32.const 0)))
    (local.set $a4 (i32.add (local.get $p) (i32.load offset=48 (i32.const 0))))
    (local.set $b4 (i32.sub (local.get $p) (i32.load offset=48 (i32.const 0))))
    (local.set $w5 (v128.load32_splat offset=20 (i32.const 0)))
    (local.set $a5 (i32.add (local.get $p) (i32.load offset=52 (i32.const 0))))
    (local.set $b5 (i32.sub (local.get $p) (i32.load offset=52 (i32.const 0))))
    (local.set $w6 (v128.load32_splat offset=24 (i32.const 0)))
    (local.set $a6 (i32.add (local.get $p) (i32.load offset=56 (i32.const 0))))
    (local.set $b6 (i32.sub (local.get $p) (i32.load offset=56 (i32.const 0))))
    (local.set $p (i32.const 0))
    (loop $next
      (local.set $sum (i32x4.splat (i32.const 2048)))
      (local.set $sum (i32x4.add (local.get $sum) (i32x4.mul (local.get $w0)
        (i32x4.add
          (i8x16.shuffle 0 1 2 3 8 9 10 11 16 17 18 19 24 25 26 27
            (v128.load align=4 (i32.add (local.get $a0) (local.get $p)))
            (v128.load offset=16 align=4 (i32.add (local.get $a0) (local.get $p))))
          (i8x16.shuffle 0 1 2 3 8 9 10 11 16 17 18 19 24 25 26 27
            (v128.load align=4 (i32.add (local.get $b0) (local.get $p)))
            (v128.load offset=16 align=4 (i32.add (local.get $b0) (local.get $p))))))))
      (local.set $sum (i32x4.add (local.get $sum) (i32x4.mul (local.get $w1)
        (i32x4.add
          (i8x16.shuffle 0 1 2 3 8 9 10 11 16 17 18 19 24 25 26 27
            (v128.load align=4 (i32.add (local.get $a1) (local.get $p)))
            (v128.load offset=16 align=4 (i32.add (local.get $a1) (local.get $p))))
          (i8x16.shuffle 0 1 2 3 8 9 10 11 16 17 18 19 24 25 26 27
            (v128.load align=4 (i32.add (local.get $b1) (local.get $p)))
            (v128.load offset=16 align=4 (i32.add (local.get $b1) (local.get $p))))))))
      (local.set $sum (i32x4.add (local.get $sum) (i32x4.mul (local.get $w2)
        (i32x4.add
          (i8x16.shuffle 0 1 2 3 8 9 10 11 16 17 18 19 24 25 26 27
            (v128.load align=4 (i32.add (local.get $a2) (local.get $p)))
            (v128.load offset=16 align=4 (i32.add (local.get $a2) (local.get $p))))
          (i8x16.shuffle 0 1 2 3 8 9 10 11 16 17 18 19 24 25 26 27
            (v128.load align=4 (i32.add (local.get $b2) (local.get $p)))
            (v128.load offset=16 align=4 (i32.add (local.get $b2) (local.get $p))))))))
      (local.set $sum (i32x4.add (local.get $sum) (i32x4.mul (local.get $w3)
        (i32x4.add
          (i8x16.shuffle 0 1 2 3 8 9 10 11 16 17 18 19 24 25 26 27
            (v128.load align=4 (i32.add (local.get $a3) (local.get $p)))
            (v128.load offset=16 align=4 (i32.add (local.get $a3) (local.get $p))))
          (i8x16.shuffle 0 1 2 3 8 9 10 11 16 17 18 19 24 25 26 27
            (v128.load align=4 (i32.add (local.get $b3) (local.get $p)))
            (v128.load offset=16 align=4 (i32.add (local.get $b3) (local.get $p))))))))
      (local.set $sum (i32x4.add (local.get $sum) (i32x4.mul (local.get $w4)
        (i32x4.add
          (i8x16.shuffle 0 1 2 3 8 9 10 11 16 17 18 19 24 25 26 27
            (v128.load align=4 (i32.add (local.get $a4) (local.get $p)))
            (v128.load offset=16 align=4 (i32.add (local.get $a4) (local.get $p))))
          (i8x16.shuffle 0 1 2 3 8 9 10 11 16 17 18 19 24 25 26 27
            (v128.load align=4 (i32.add (local.get $b4) (local.get $p)))
            (v128.load offset=16 align=4 (i32.add (local.get $b4) (local.get $p))))))))
      (local.set $sum (i32x4.add (local.get $sum) (i32x4.mul (local.get $w5)
        (i32x4.add
          (i8x16.shuffle 0 1 2 3 8 9 10 11 16 17 18 19 24 25 26 27
            (v128.load align=4 (i32.add (local.get $a5) (local.get $p)))
            (v128.load offset=16 align=4 (i32.add (local.get $a5) (local.get $p))))
          (i8x16.shuffle 0 1 2 3 8 9 10 11 16 17 18 19 24 25 26 27
            (v128.load align=4 (i32.add (local.get $b5) (local.get $p)))
            (v128.load offset=16 align=4 (i32.add (local.get $b5) (local.get $p))))))))
      (local.set $sum (i32x4.add (local.get $sum) (i32x4.mul (local.get $w6)
        (i32x4.add
          (i8x16.shuffle 0 1 2 3 8 9 10 11 16 17 18 19 24 25 26 27
            (v128.load align=4 (i32.add (local.get $a6) (local.get $p)))
            (v128.load offset=16 align=4 (i32.add (local.get $a6) (local.get $p))))
          (i8x16.shuffle 0 1 2 3 8 9 10 11 16 17 18 19 24 25 26 27
            (v128.load align=4 (i32.add (local.get $b6) (local.get $p)))
            (v128.load offset=16 align=4 (i32.add (local.get $b6) (local.get $p))))))))
      (v128.store align=4 (local.get $out)
        (i32x4.min_s (v128.const i32x4 65535 65535 65535 65535)
          (i32x4.max_s (v128.const i32x4 -32768 -32768 -32768 -32768)
            (i32x4.shr_s (local.get $sum) (i32.const 12)))))
      (local.set $out (i32.add (local.get $out) (i32.const 16)))
      (local.set $p (i32.add (local.get $p) (i32.const 32)))
      (br_if $next (i32.gt_s
        (local.tee $count (i32.sub (local.get $count) (i32.const 4)))
        (i32.const 0))))))
