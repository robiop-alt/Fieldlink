"""Read-only, geographically limited traffic for Drone Studio."""
import json
import math
import os
import time
from datetime import datetime, timedelta, timezone
from urllib.parse import urlencode
from urllib.request import Request, urlopen

FEEDS = {"bus", "tram", "ship", "aircraft", "scooter", "drone"}


def fetch(url, body=None, headers=None):
    values = {"Accept": "application/json", "User-Agent": "OFFSET-DroneStudio/1"}
    values.update(headers or {})
    data = None
    if body is not None:
        values["Content-Type"] = "application/json"
        data = json.dumps(body).encode()
    with urlopen(Request(url, data, values), timeout=9) as response:
        return json.load(response)


def entur(path, query, variables):
    data = fetch("https://api.entur.io/" + path + "/graphql",
                 {"query": query, "variables": variables}, {"ET-Client-Name": "offset-dronestudio"})
    if data.get("errors"):
        raise ValueError("Provider query failed")
    return data["data"]["vehicles"]


def epoch(value):
    if isinstance(value, (float, int)):
        return value
    stamp = datetime.fromisoformat(value.replace("Z", "+00:00"))
    return (stamp if stamp.tzinfo else stamp.replace(tzinfo=timezone.utc)).timestamp()


def ships(south, west, north, east):
    now = datetime.now(timezone.utc)
    body = {"bbox": f"{west},{south},{east},{north}",
            "start": (now-timedelta(minutes=5)).strftime("%Y%m%d%H%M"),
            "end": (now+timedelta(minutes=1)).strftime("%Y%m%d%H%M"), "minSpeed": -1}
    result = fetch("https://kystdatahuset.kystverket.no/ws/api/ais/positions/within-bbox-time", body)
    if not result.get("success"):
        raise ValueError("AIS data unavailable")
    latest = {}
    for row in result["data"]:
        ident, stamp, lon, lat = row[:4]
        if isinstance(ident, int) and (ident not in latest or stamp > latest[ident][4]):
            latest[ident] = (ident, f"MMSI {ident}", lat, lon, stamp, None, row[4], "ship")
    return latest.values()


def observations(layer, lat, lon):
    # Aircraft cross a city in minutes. Match their filter to the provider's
    # 30-nautical-mile search; surface traffic stays local to the shot.
    dy = {"aircraft": 30 * 1.852 / 111.2, "ship": .135}.get(layer, .035)
    dx = dy / max(.01, math.cos(math.radians(lat)))
    south, west = max(-90, lat-dy), max(-180, lon-dx)
    north, east = min(90, lat+dy), min(180, lon+dx)
    box = dict(minLat=south, minLon=west, maxLat=north, maxLon=east)
    if layer in ("bus", "tram"):
        vehicles = entur("realtime/v2/vehicles", """
          query($box:BoundingBox!, $mode:VehicleModeEnumeration!) {
            vehicles(boundingBox:$box, mode:$mode) {
              vehicleId bearing lastUpdated location { latitude longitude } line { publicCode }
            }
          }""", {"box": box, "mode": layer.upper()})
        rows = [(v["vehicleId"], (v.get("line") or {}).get("publicCode"), v["location"]["latitude"],
                 v["location"]["longitude"], v["lastUpdated"], None, v.get("bearing"), layer) for v in vehicles if v.get("location")]
    elif layer == "scooter":
        vehicles = entur("mobility/v2", """
          query($lat:Float!, $lon:Float!) {
            vehicles(lat:$lat,lon:$lon,range:3200,count:80,formFactors:[SCOOTER_STANDING],
                     includeReserved:false,includeDisabled:false) { id lat lon }
          }""", {"lat": lat, "lon": lon})
        rows = [(v["id"], "Available scooter", v["lat"], v["lon"], time.time(), None, None, layer) for v in vehicles]
    elif layer == "ship":
        rows = ships(south, west, north, east)
    elif layer == "aircraft" or not os.environ.get("SAFESKY_API_KEY"):
        radius_nm = 30 if layer == "aircraft" else 5
        data = fetch(f"https://api.adsb.lol/v2/point/{lat:.3f}/{lon:.3f}/{radius_nm}")
        now = data["now"]
        if now > 100_000_000_000:
            now /= 1000
        rows = []
        for aircraft in data["ac"]:
            if (aircraft.get("category") == "B6") != (layer == "drone"):
                continue
            height = aircraft.get("alt_geom", aircraft.get("alt_baro"))
            if (aircraft.get("alt_baro") == "ground" or not isinstance(height, (int, float))
                    or aircraft.get("seen_pos") is None):
                continue
            kind = layer
            if layer == "aircraft":
                kind = {"A7": "helicopter", "A1": "light-plane"}.get(aircraft.get("category"), layer)
            rows.append((aircraft["hex"], aircraft.get("flight"), aircraft.get("lat"),
                         aircraft.get("lon"), now-aircraft["seen_pos"], height*0.3048, aircraft.get("track"), kind))
    else:
        key = os.environ["SAFESKY_API_KEY"]
        viewport = ",".join(f"{c:.4f}" for c in (south, west, north, east))
        data = fetch("https://public-api.safesky.app/v1/beacons?" + urlencode({"viewport": viewport}),
                     headers={"x-api-key": key})
        rows = [(v["id"], v.get("call_sign"), v["latitude"], v["longitude"], v["last_update"], v.get("altitude"), v.get("course"), layer)
                for v in data if v.get("beacon_type") == "UAV" and v.get("status") == "AIRBORNE"]
    fresh = []
    for ident, label, y, x, stamp, alt, heading, kind in rows:
        if not ident or not stamp or y is None or x is None or not (south <= y <= north and west <= x <= east):
            continue
        timestamp = epoch(stamp)
        if not -10 <= time.time()-timestamp <= (300 if layer=="ship" else 120):
            continue
        if layer in ("aircraft", "drone") and not isinstance(alt, (float, int)):
            continue
        fresh.append(dict(id=str(ident), label=str(label or ident).strip()[:64], lat=y, lon=x,
                          ts=round(timestamp*1000), alt=alt, kind=kind,
                          heading=heading if isinstance(heading, (int, float)) and 0 <= heading < 360 else None))
    fresh.sort(key=lambda v: ((v["lat"]-lat)/dy)**2 + ((v["lon"]-lon)/dx)**2)
    return fresh[:80]
