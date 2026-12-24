// host.fs.read and host.fs.write.
package hostio

import (
	"crypto/rand"
	"encoding/base64"
	"os"
	"path/filepath"
	"slices"
	"strconv"

	"github.com/alanremarc/babavoss/host/internal/domain"
	"github.com/alanremarc/babavoss/host/internal/ports"
)

// tempPrefix begins the name of a file that is still being written.
const tempPrefix = ".babavoss-tmp-"

func checkEncoding(encoding string) error {
	if encoding != "" && encoding != "utf8" && encoding != "base64" {
		return domain.NewError(domain.E_INVALID, `encoding must be "utf8" or "base64", not %q`, encoding)
	}
	return nil
}

func (e *Executor) readFile(params domain.FsReadParams, hctx ports.HostCallContext) (domain.FsReadResult, error) {
	none := domain.FsReadResult{}
	if err := checkEncoding(params.Encoding); err != nil {
		return none, err
	}
	at, err := locate(domain.CallFsRead, params.Path, false, hctx)
	if err != nil {
		return none, err
	}
	root, err := at.open()
	if err != nil {
		return none, fileError(params.Path, err)
	}
	defer root.Close()
	info, err := root.Stat(at.rel)
	switch {
	case err != nil:
		return none, fileError(params.Path, err)
	case params.ListDir && !info.IsDir():
		return none, domain.NewError(domain.E_INVALID, "%q is not a directory", params.Path)
	case !params.ListDir && info.IsDir():
		return none, domain.NewError(domain.E_INVALID, "%q is a directory: list it with listDir", params.Path)
	case !params.ListDir && !info.Mode().IsRegular():
		return none, domain.NewError(domain.E_INVALID, "%q is not a file", params.Path)
	}

	if params.ListDir {
		dir, err := root.Open(at.rel)
		if err != nil {
			return none, fileError(params.Path, err)
		}
		defer dir.Close()
		names, err := dir.Readdirnames(-1)
		if err != nil {
			return none, fileError(params.Path, err)
		}
		slices.Sort(names)
		names = append([]string{}, names...) // an empty directory has a list too
		return domain.FsReadResult{Path: params.Path, Entries: &names}, nil
	}

	file, err := root.Open(at.rel)
	if err != nil {
		return none, fileError(params.Path, err)
	}
	defer file.Close()
	data, err := readUpTo(file, e.maxPayload, strconv.Quote(params.Path))
	if err != nil {
		return none, fileError(params.Path, err)
	}
	content := string(data)
	if params.Encoding == "base64" {
		content = base64.StdEncoding.EncodeToString(data)
	}
	return domain.FsReadResult{Path: params.Path, Content: &content}, nil
}

func writeFile(params domain.FsWriteParams, hctx ports.HostCallContext) (domain.FsWriteResult, error) {
	none := domain.FsWriteResult{}
	if err := checkEncoding(params.Encoding); err != nil {
		return none, err
	}
	if !params.Remove && params.Content == nil {
		return none, domain.NewError(domain.E_INVALID, "host.fs.write needs content, or remove")
	}
	at, err := locate(domain.CallFsWrite, params.Path, params.Remove, hctx)
	if err != nil {
		return none, err
	}
	root, err := at.open()
	if err != nil {
		return none, fileError(params.Path, err)
	}
	defer root.Close()

	info, statErr := root.Lstat(at.rel)
	if statErr == nil && info.IsDir() {
		return none, domain.NewError(domain.E_INVALID, "%q is a directory", params.Path)
	}
	if params.Remove {
		if err := root.Remove(at.rel); err != nil {
			return none, fileError(params.Path, err)
		}
		return domain.FsWriteResult{Path: params.Path, Removed: true}, nil
	}

	data := []byte(*params.Content)
	if params.Encoding == "base64" {
		if data, err = base64.StdEncoding.DecodeString(*params.Content); err != nil {
			return none, domain.NewError(domain.E_INVALID, "content is not base64: %v", err)
		}
	}
	if err := replaceFile(root, at.rel, data, info); err != nil {
		return none, fileError(params.Path, err)
	}
	written := len(data)
	return domain.FsWriteResult{Path: params.Path, BytesWritten: &written}, nil
}

// replaceFile writes a file whole: whoever reads it sees the old content or the new, never a part. A file that was there
// keeps its permissions; before is nil when none was.
func replaceFile(root *os.Root, rel string, data []byte, before os.FileInfo) error {
	dir := filepath.Dir(rel)
	if err := root.MkdirAll(dir, 0o755); err != nil {
		return err
	}
	temp := filepath.Join(dir, tempPrefix+rand.Text())
	err := root.WriteFile(temp, data, 0o644)
	if err == nil && before != nil {
		err = root.Chmod(temp, before.Mode().Perm())
	}
	if err == nil {
		err = root.Rename(temp, rel)
	}
	if err != nil {
		_ = root.Remove(temp)
	}
	return err
}
