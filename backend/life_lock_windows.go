package main

import (
	"os"
	"syscall"
	"unsafe"
)

var lockFileEx = syscall.NewLazyDLL("kernel32.dll").NewProc("LockFileEx")

func lockProgressFile(file *os.File) error {
	const exclusiveImmediate = 3
	// Lock one byte far beyond the journal contents. File close releases
	// the lock, including after an interrupted server process.
	region := syscall.Overlapped{Offset: 0xfffffff8, OffsetHigh: 0x7fffffff}
	ok, _, err := lockFileEx.Call(file.Fd(), exclusiveImmediate, 0, 1, 0, uintptr(unsafe.Pointer(&region)))
	if ok == 0 {
		return err
	}
	return nil
}
