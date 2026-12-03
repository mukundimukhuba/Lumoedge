#!/usr/bin/env python3
"""Deploy the Next.js app to the existing Vercel project via Vercel CLI.

Preserves the known project/team ids when GitHub secrets are unset so the
same production project (lumoedge.com / lumoedge.vercel.app) stays targeted.
"""
from __future__ import annotations

import os
import shutil
import subprocess
import sys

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
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
TARGET = os.environ.get("VERCEL_DEPLOY_TARGET") or "production"

if not TOKEN:
    print("Missing VERCEL_TOKEN", file=sys.stderr)
    sys.exit(1)

sync = os.path.join(os.path.dirname(__file__), "vercel_sync_project.py")
sync_result = subprocess.run([sys.executable, sync], cwd=ROOT)
if sync_result.returncode != 0:
    sys.exit(sync_result.returncode)

if not shutil.which("vercel") and not shutil.which("npx"):
    print("Neither vercel nor npx found on PATH", file=sys.stderr)
    sys.exit(1)

env = os.environ.copy()
env["VERCEL_ORG_ID"] = TEAM_ID
env["VERCEL_PROJECT_ID"] = PROJECT_ID
env["VERCEL_TOKEN"] = TOKEN

if shutil.which("vercel"):
    cmd = ["vercel", "deploy", "--yes", "--token", TOKEN]
else:
    cmd = ["npx", "--yes", "vercel@latest", "deploy", "--yes", "--token", TOKEN]

if TARGET == "production":
    cmd.append("--prod")

print(f"Deploying from {ROOT}")
print(f"Project: {PROJECT_ID}")
print(f"Team/Org: {TEAM_ID}")
print(f"Target: {TARGET}")
print("Command:", " ".join(cmd[:-2] + ["--token", "***"]))

result = subprocess.run(cmd, cwd=ROOT, env=env)
sys.exit(result.returncode)
