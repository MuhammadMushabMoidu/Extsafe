//go:build darwin || linux

package main

import (
	"context"
	"errors"
	"os/exec"
	"runtime"
)

func openBrowser(ctx context.Context, url string) error {
	if runtime.GOOS == "darwin" {
		return exec.CommandContext(ctx, "/usr/bin/open", url).Run()
	}
	for _, command := range [][]string{{"xdg-open", url}, {"gio", "open", url}, {"wslview", url}} {
		if err := exec.CommandContext(ctx, command[0], command[1:]...).Run(); err == nil {
			return nil
		}
		if err := ctx.Err(); err != nil {
			return err
		}
	}
	return errors.New("no graphical browser launcher succeeded")
}
