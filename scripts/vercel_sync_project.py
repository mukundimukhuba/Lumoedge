#!/usr/bin/env python3
"""Reset the existing Vercel project away from the shutdown-stub settings.

The stub deploy used framework=None, buildCommand/installCommand="true", and
outputDirectory="." — those project settings break Next.js Git deployments.
"""
from __future__ import annotations

import json
import os
import sys
import urllib.error
import urllib.request

TOKEN = (
    os.environ.get("VERCEL_TOKEN")
    or os.environ.get("VERCEL_ACCESS_TOKEN")
    or ""
)
PROJECT_ID = (
    os.environ.get("VERCEL_PROJECT_ID") or "prj_fRIFCFi1sfhC5iELndsuekR3l3qm"
)
TEAM_ID = (
    os.environ.get("VERCEL_TEAM_ID")
    or os.environ.get("VERCEL_ORG_ID")
    or "team_AIHT521u3r2h9DXR2QJkNQ8I"
)

if not TOKEN:
    print("Missing VERCEL_TOKEN", file=sys.stderr)
    sys.exit(1)


def api(method: str, path: str, body: dict | None = None):
    if "?" in path:
        url = f"https://api.vercel.com{path}&teamId={TEAM_ID}"
    else:
        url = f"https://api.vercel.com{path}?teamId={TEAM_ID}"
    headers = {"Authorization": f"Bearer {TOKEN}"}
    data = None
    if body is not None:
        data = json.dumps(body).encode()
        headers["Content-Type"] = "application/json"
    req = urllib.request.Request(url, data=data, headers=headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=60) as resp:
            return resp.status, json.loads(resp.read().decode())
    except urllib.error.HTTPError as e:
        raw = e.read().decode()
        try:
            return e.code, json.loads(raw)
        except Exception:
            return e.code, {"raw": raw}


status, project = api("GET", f"/v9/projects/{PROJECT_ID}")
print("GET project", status)
if status != 200:
    print(json.dumps(project, indent=2)[:2000])
    sys.exit(1)

print(
    "current:",
    {
        "framework": project.get("framework"),
        "buildCommand": project.get("buildCommand"),
        "installCommand": project.get("installCommand"),
        "outputDirectory": project.get("outputDirectory"),
        "nodeVersion": project.get("nodeVersion"),
    },
)

payload = {
    "framework": "nextjs",
    "buildCommand": "npm run build",
    "installCommand": "npm ci",
    "outputDirectory": None,
    "devCommand": "npm run dev",
}

status, updated = api("PATCH", f"/v9/projects/{PROJECT_ID}", body=payload)
print("PATCH project", status)
if status not in (200, 201):
    print(json.dumps(updated, indent=2)[:3000])
    sys.exit(1)

print(
    "updated:",
    {
        "framework": updated.get("framework"),
        "buildCommand": updated.get("buildCommand"),
        "installCommand": updated.get("installCommand"),
        "outputDirectory": updated.get("outputDirectory"),
        "nodeVersion": updated.get("nodeVersion"),
    },
)
