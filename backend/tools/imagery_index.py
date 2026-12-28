"""Publish only complete satellite grids, including during resumable builds."""
import json
import os
from pathlib import Path


def publish():
    root = Path('backend/data/cover')
    index = Path('frontend/public/imagery.json')
    files = sorted(p.stem for prefix in ('s2-16-', 's2-64-', 'ob23-', 'chm-', 'roof-')
                   for p in root.glob(prefix+'*.gz'))
    temp = index.with_suffix(f'.{os.getpid()}.tmp')
    temp.write_text(json.dumps(files, separators=(',', ':')))
    temp.replace(index)


if __name__ == '__main__':
    publish()
