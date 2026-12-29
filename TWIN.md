# Kifisia Digital Twin

The separate /digital-twin/ page uses local GeoJSON. The overhead comparison and Mobility mode request Esri imagery. The Observatory retains its original building and shade layers.

## Mobility

Open `/digital-twin/#mobility`. The directory uses Athens Transit v2 vehicles and Line M1, filtered to the local map extent. An exact line search also includes vehicles on that line outside the extent. The dated run ID in a shared link can expire. Stop boards and trip details refresh every 30 seconds. Feed polling follows the suggested next update within 15–60 seconds. Positions older than 150 seconds drop off the map.

Buses use GPS with estimated motion along the supplied path for up to 90 seconds or the next stop. M1 uses time and distance knots, including station dwell. These are indicative locations. Speed is an estimate based on motion data. The follow camera offers Behind, Side and Above views. The modelled streets and buildings end at the local data boundary. Run `node scripts/check-mobility.mjs` to check motion and coordinate conversion.

## Evidence and limits

[Living Nicosia’s registry](https://nicosia.abasis.ai/api/sources) reports 67,501 retained Department of Lands and Surveys footprints and 49,910 open-map additions. Its [model credits](https://nicosia.abasis.ai/assets/city-Bz3YjRi4.js) describe mapped heights and floors, procedural details, mapped trees and canopy, simulated vehicles and signals. Its Waze and municipal observation feeds do not establish that the moving cars are tracked. Nicosia credits Mapterhorn and Copernicus for terrain.

The [Hellenic Cadastre INSPIRE inventory](https://ktimatologio.gr/pliroforiako-yliko/geoxorika/42) did not establish equivalent public building survey coverage for Kifisia. [Greek orthophotos](https://ktimatologio.gr/e-services/22) are a potential review source. No cadastral imagery was copied. The local 30 m Copernicus surface model includes vegetation and buildings. It is unsuitable as a bare-earth reference for individual roof heights. The scene uses a flat ground plane. Shadows, windows, balconies, lighting and traffic are illustrative. No live traffic feed drives these vehicles.

## Local comparison

The original 17,675 OSM records included small fragments, ruins and construction. The twin retained 17,597 after excluding footprints under 8 m², ruins and construction. Exclusions can omit real small structures. The November 2026 Overture extract had 17,656 OSM and 3,482 Microsoft records with centroids in the municipality. It supplied only one explicit height and 21 floor counts, already present in local OSM. The in-boundary centroid test is for reporting only.

The build keeps local OSM geometry. Microsoft candidates must lie wholly inside the municipality, have confidence ≥0.90, area ≥20 m² and more than 1 m separation from OSM buildings. They must avoid mapped street and path centrelines and competing detections of greater confidence. These are screening choices, not validated accuracy thresholds. Of 2,630 retained candidates, 1,695 have supporting height grid coverage. The other 935 appear only in the imagery comparison. The displayed building total is 19,292.

One OSM height and 21 mapped floor counts take priority. Floors use an illustrative 3.2 m each. For most other buildings, the height is the area-weighted median of [Athens GIS](https://athensgis.gr/) Copernicus 2021 grid values from 2 to 60 m. Valid cells must cover at least half the footprint. A total of 16,993 use the grid and 2,277 use assumptions of 3 or 8 m. Estimates changed on 4,200 matched OSM geometries. This measures sensitivity to the method, not accuracy against a survey.

Comparison checks near the Grove and in Ekali showed possible roof offsets and false detections. Imagery may differ in date or viewing angle. The overlay supports visual inspection only. The 37,215 tree forms represent canopy peaks, not individual surveyed trees. Peaks inside mapped parks may use canopy height alone where density is missing. The build excludes centres inside modelled buildings and within 1.2 m of mapped routes. Vehicles follow selected road segments at illustrative speeds. The extra 1,458 service links, paths and other connections are cartographic context.

## Rebuild from source

Use QGIS Python with GDAL, Shapely 2, pyproj, NumPy and SciPy. The repository's prepare-sports-buildings.ps1 and prepare-open-data.ps1 produce the local OSM building extract and clipped tree density. Retain the original Building_height_2021.tif in scripts/downloads. From the repository root, use GDAL's ogr2ogr to generate the additional network.

```sh
ogr2ogr -f GeoJSON scripts/downloads/twin-paths.geojson scripts/downloads/greece-latest.osm.pbf lines -spat 23.765 38.055 23.89 38.13 -clipsrc public/data/kifisia-boundary.geojson -where "highway IN ('service','footway','steps','pedestrian','path','cycleway','motorway_link','primary_link','secondary_link','tertiary_link','trunk_link')" -select highway -lco RFC7946=YES
```

[Overture release 2026-11-18.0, partition 00208](https://stac.overturemaps.org/2026-11-18.0/buildings/building/00208/00208.json) was the sole intersecting building partition. To reproduce the extract while this release is hosted, run the following in DuckDB with HTTPFS and spatial loaded. For later releases recheck the partition bounds.

```sql
COPY (
  SELECT id, sources, height, num_floors, roof_shape, class, subtype, ST_AsText(geometry) AS wkt
  FROM read_parquet('https://overturemaps-us-west-2.s3.us-west-2.amazonaws.com/release/2026-11-18.0/theme=buildings/type=building/part-00208-ecadacd2-5342-5254-b3cb-05978a67fc21-c000.zstd.parquet')
  WHERE bbox.xmin<=23.89 AND bbox.xmax>=23.765 AND bbox.ymin<=38.13 AND bbox.ymax>=38.055
    AND NOT coalesce(is_underground,false)
) TO 'scripts/downloads/kifisia-overture.ndjson' (FORMAT JSON);
```

Run `python scripts/prepare-greenery.py --twin`, then `python scripts/build-twin.py`, `npm run check:data` and `npm run build`. The published GeoJSON contains derived geometry and height provenance. OpenStreetMap contributors and Microsoft ML Buildings via [Overture Maps](https://docs.overturemaps.org/attribution/) supply footprints under [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/).
