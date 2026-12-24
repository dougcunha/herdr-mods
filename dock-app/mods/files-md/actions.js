import { quote } from "./disk.js";

// The programs that change files. Each one returns an exec spec, [program, [args]], for the
// files-md-menu mod. Local Windows uses PowerShell; macOS, Linux and other machines use sh.
// "{{value}}" / "{{value:ps}}" is the name that the person types in the menu.
const ps = (script, ...args) => ["powershell", ["-NoProfile", "-Command", `$ErrorActionPreference = 'Stop'; & { ${script} } ${args.join(" ")}`]];
const sh = (script, ...args) => ["sh", ["-c", script, "files", ...args]];
const COPY_NAME_PS = "function Free($d, $n, $dir) { $b = if ($dir) { $n } else { [IO.Path]::GetFileNameWithoutExtension($n) }; $e = if ($dir) { '' } else { [IO.Path]::GetExtension($n) }; if (-not $b) { $b = $n; $e = '' }; $t = Join-Path $d \"$b - Copy$e\"; $i = 2; while (Test-Path -LiteralPath $t) { $t = Join-Path $d \"$b - Copy ($i)$e\"; $i++ }; $t }";
const COPY_NAME_SH = 'free() { n=${2##*/}; b=$n; e=""; if [ ! -d "$2" ]; then case "$n" in ?*.*) b=${n%.*}; e=".${n##*.}";; esac; fi; t="$1/$b copy$e"; i=2; while [ -e "$t" ] || [ -L "$t" ]; do t="$1/$b copy $i$e"; i=$((i+1)); done; }';
export const FS = {
  windows: {
    newFile: dir => ps("param($d, $n) $t = Join-Path $d $n; if (Test-Path -LiteralPath $t) { throw \"'$n' already exists\" }; [IO.File]::Create($t).Dispose()", quote(dir), "{{value:ps}}"),
    newFolder: dir => ps("param($d, $n) $t = Join-Path $d $n; if (Test-Path -LiteralPath $t) { throw \"'$n' already exists\" }; [void][IO.Directory]::CreateDirectory($t)", quote(dir), "{{value:ps}}"),
    rename: path => ps("param($p, $n) $t = Join-Path (Split-Path -LiteralPath $p) $n; if ((Test-Path -LiteralPath $t) -and -not ((Split-Path -Leaf $p) -ieq $n)) { throw \"'$n' already exists\" }; Rename-Item -LiteralPath $p -NewName $n", quote(path), "{{value:ps}}"),
    // To the Recycle Bin, as Explorer does.
    remove: (path, dir) => ps(`param($p) Add-Type -AssemblyName Microsoft.VisualBasic; [Microsoft.VisualBasic.FileIO.FileSystem]::${dir ? "DeleteDirectory" : "DeleteFile"}($p, 'OnlyErrorDialogs', 'SendToRecycleBin')`, quote(path)),
    duplicate: path => ps(`param($p) ${COPY_NAME_PS}; $d = Split-Path -LiteralPath $p; Copy-Item -LiteralPath $p -Destination (Free $d (Split-Path -Leaf $p) (Test-Path -LiteralPath $p -PathType Container)) -Recurse`, quote(path)),
    paste: (src, dir, cut) => ps(`param($s, $d, $m) ${COPY_NAME_PS}; $n = Split-Path -Leaf $s; if (-not (Test-Path -LiteralPath $s)) { throw "'$n' is no longer there" }; $full = [IO.Path]::GetFullPath($d).TrimEnd('\\') + '\\'; if ($full.StartsWith([IO.Path]::GetFullPath($s).TrimEnd('\\') + '\\', 'OrdinalIgnoreCase')) { throw 'Cannot paste a folder into itself' }; $t = Join-Path $d $n; if ($m -eq '1') { if (Test-Path -LiteralPath $t) { if ([IO.Path]::GetFullPath($t) -eq [IO.Path]::GetFullPath($s)) { return }; throw "'$n' already exists in this folder" }; Move-Item -LiteralPath $s -Destination $t } else { if (Test-Path -LiteralPath $t) { $t = Free $d $n (Test-Path -LiteralPath $s -PathType Container) }; Copy-Item -LiteralPath $s -Destination $t -Recurse }`, quote(src), quote(dir), cut ? "'1'" : "'0'"),
  },
  posix: {
    newFile: dir => sh('t="$1/$2"; if [ -e "$t" ] || [ -L "$t" ]; then echo "\'$2\' already exists" >&2; exit 1; fi; : > "$t"', dir, "{{value}}"),
    newFolder: dir => sh('t="$1/$2"; if [ -e "$t" ] || [ -L "$t" ]; then echo "\'$2\' already exists" >&2; exit 1; fi; mkdir -- "$t"', dir, "{{value}}"),
    // -ef: a change of case only, on a disk that ignores case, finds the same file.
    rename: path => sh('t="${1%/*}/$2"; if { [ -e "$t" ] || [ -L "$t" ]; } && ! [ "$1" -ef "$t" ]; then echo "\'$2\' already exists" >&2; exit 1; fi; mv -- "$1" "$t"', path, "{{value}}"),
    // No trash on every machine: this deletes for good, and the confirm step says so.
    remove: path => sh('rm -rf -- "$1"', path),
    duplicate: path => sh(`${COPY_NAME_SH}; free "\${1%/*}" "$1"; cp -R -- "$1" "$t"`, path),
    paste: (src, dir, cut) => sh(`${COPY_NAME_SH}; s=$1; d=$2; n=\${s##*/}; if [ ! -e "$s" ] && [ ! -L "$s" ]; then echo "'$n' is no longer there" >&2; exit 1; fi; case "$d/" in "$s/"*) echo "Cannot paste a folder into itself" >&2; exit 1;; esac; t="$d/$n"; if [ "$3" = 1 ]; then [ "$t" = "$s" ] && exit 0; if [ -e "$t" ] || [ -L "$t" ]; then echo "'$n' already exists in this folder" >&2; exit 1; fi; mv -- "$s" "$t"; else if [ -e "$t" ] || [ -L "$t" ]; then free "$d" "$s"; fi; cp -R -- "$s" "$t"; fi`, src, dir, cut ? "1" : "0"),
  },
};
