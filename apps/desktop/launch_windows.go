package main

import (
	"context"
	"fmt"
	"os"
	"path/filepath"
	"syscall"
	"unsafe"
)

func openBrowser(_ context.Context, url string) error {
	system := os.Getenv("SystemRoot")
	if !filepath.IsAbs(system) {
		return fmt.Errorf("Windows system directory is unavailable")
	}
	shell := syscall.NewLazyDLL(filepath.Join(system, "System32", "shell32.dll"))
	open := shell.NewProc("ShellExecuteW")
	if err := open.Find(); err != nil {
		return err
	}
	action, _ := syscall.UTF16PtrFromString("open")
	address, err := syscall.UTF16PtrFromString(url)
	if err != nil {
		return err
	}
	result, _, _ := open.Call(0, uintptr(unsafe.Pointer(action)), uintptr(unsafe.Pointer(address)), 0, 0, 1)
	if result <= 32 {
		return fmt.Errorf("Windows could not launch its default browser (code %d)", result)
	}
	return nil
}
