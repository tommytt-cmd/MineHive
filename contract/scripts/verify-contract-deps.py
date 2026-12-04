#!/usr/bin/env python3
"""Verify exact vendored Solidity dependencies without network access."""
import hashlib
from pathlib import Path
root = Path(__file__).resolve().parents[1]
manifest = root / 'lib/SHA256SUMS'
entries = [line.split('  ', 1) for line in manifest.read_text().splitlines()]
for expected, name in entries:
    path = root / name
    if not path.is_file() or hashlib.sha256(path.read_bytes()).hexdigest() != expected:
        raise SystemExit(f'Dependency checksum mismatch: {name}')
tracked = {name for _, name in entries}
actual = {str(p.relative_to(root)) for p in (root / 'lib').rglob('*') if p.is_file() and p != manifest}
if tracked != actual:
    raise SystemExit('Dependency file set differs from the checksum manifest')
print(f'Verified {len(entries)} vendored dependency files')
