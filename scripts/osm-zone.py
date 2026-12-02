#!/usr/bin/env python3
"""A zone's outline from OpenStreetMap's own administrative boundaries.

For countries Geofabrik does not split (Austria, Switzerland, Belgium,
Denmark, Croatia), a zone is one or more administrative areas named by their
ISO 3166-2 codes in the catalogue (`limite` in map-regions.json): Tirol is
AT-7, the Région lémanique is CH-VD + CH-VS + CH-GE. Their boundary relations
are read from the country's Geofabrik extract (already downloaded for the
business file) and joined into one MultiPolygon, the same GeoJSON Feature
`poly-to-geojson.py` writes, which both `pmtiles extract --region` and
`osmium extract -p` take.

Usage: osm-zone.py <country.osm.pbf> <out.geojson> CODE [CODE...]
Prints the zone's bbox ("west,south,east,north", rounded outwards).
Fails when a code has no boundary in the extract: a zone missing a piece must
not be published looking whole.
"""
import json
import math
import os
import subprocess
import sys
import tempfile


def main():
    pbf, out, codes = sys.argv[1], sys.argv[2], sys.argv[3:]
    if not codes:
        sys.exit("no codes")
    with tempfile.TemporaryDirectory() as tmp:
        tagged = os.path.join(tmp, "tagged.pbf")
        seq = os.path.join(tmp, "zone.geojsonseq")
        # The relations with those codes, and the ways and nodes they need.
        subprocess.run(["osmium", "tags-filter", pbf, "r/ISO3166-2=" + ",".join(codes),
                        "-o", tagged, "--overwrite"], check=True)
        subprocess.run(["osmium", "export", tagged, "-f", "geojsonseq",
                        "--geometry-types=polygon", "-o", seq, "--overwrite"], check=True)
        polygons, found = [], set()
        with open(seq, encoding="utf-8") as fh:
            for line in fh:
                line = line.strip().lstrip("\x1e")
                if not line:
                    continue
                feature = json.loads(line)
                tags = feature.get("properties") or {}
                code = tags.get("ISO3166-2")
                if code not in codes or tags.get("boundary") != "administrative":
                    continue
                geometry = feature["geometry"]
                if geometry["type"] == "Polygon":
                    polygons.append(geometry["coordinates"])
                elif geometry["type"] == "MultiPolygon":
                    polygons.extend(geometry["coordinates"])
                found.add(code)
    missing = sorted(set(codes) - found)
    if missing:
        sys.exit(f"no boundary for {' '.join(missing)}")
    with open(out, "w", encoding="utf-8") as fh:
        json.dump({"type": "Feature", "properties": {},
                   "geometry": {"type": "MultiPolygon", "coordinates": polygons}}, fh)
    xs = [p[0] for poly in polygons for ring in poly for p in ring]
    ys = [p[1] for poly in polygons for ring in poly for p in ring]
    down = lambda v: math.floor(v * 1000) / 1000
    up = lambda v: math.ceil(v * 1000) / 1000
    print(f"{down(min(xs))},{down(min(ys))},{up(max(xs))},{up(max(ys))}")
    print(f"{' '.join(codes)}: {len(polygons)} polygon(s)", file=sys.stderr)


if __name__ == "__main__":
    main()
