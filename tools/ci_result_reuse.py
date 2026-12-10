"""Narrow, read-only cross-SHA reuse pilot; never a release authorization."""
import datetime as dt
import hashlib
import io
import json
import os
import pathlib
import platform
import re
import subprocess
import tempfile
import zipfile
from urllib.parse import urlencode

REPO = "rabotattsbp-cpu/g-calendar"
BRANCH = "qa/g-calendar-ci-result-reuse"
WORKFLOW = ".github/workflows/ci-result-reuse.yml"
JOB = "Isolated event regression proof pilot"
CHECK = "calendar-event-regression-v1"
FRESH_ARTIFACT = "calendar-event-proof-fresh"
REVIEWED = {
    "calendar/core.mjs": "9df5b53af7ce13c54805a233aeeb2078e76e51eb",
    "calendar/ui.mjs": "7b921fef73fc38ab382eaa3bc306f894468b1f98",
    "calendar/storage.mjs": "c79b687b5bf7d8bfe03e32e469c14ae2813edec2",
    "calendar/backup.mjs": "0df25afba679510486a2f3b103c4d442de02e034",
    "tests/extended-events.test.mjs": "4b9b90dbb688cde20e517c50e7d5c1be32665999",
}
CONTROL = (WORKFLOW, "tools/ci_result_reuse.py", "tests/test_ci_result_reuse.py")
SELECTOR = "docs/qa/CI-REUSE-SOURCE.json"
IMAGE_DIGEST = "node@sha256:bb1bfa8eeb0ecbb463fc52f1b689d147b73f53cc57ab6cf0d22eb27504e27070"
IMAGE_ID = "sha256:7dfa97071740a6730106eca79b14d317ab14856f0f1e0ada9e911f50f1ddfaa9"
MAX_SOURCES = 8
ENV = ["PATH=/usr/local/bin:/usr/bin:/bin", "TZ=UTC", "LANG=C.UTF-8",
       "LC_ALL=C.UTF-8", "HOME=/tmp"]
ARGS = ["node", "--test", "tests/extended-events.test.mjs"]
CONTAINER = ["--network", "none", "--read-only", "--cap-drop", "ALL",
             "--security-opt", "no-new-privileges", "--user", "65534:65534",
             "--pids-limit", "128", "--memory", "512m", "--ipc", "none",
             "--tmpfs", "/tmp:rw,noexec,nosuid,nodev,size=64m,mode=1777",
             "--platform", "linux/amd64", "--workdir", "/input",
             "--entrypoint", "/usr/bin/env"]

def sha256(data):
    return hashlib.sha256(data).hexdigest()

def canonical(value):
    return json.dumps(value, sort_keys=True, separators=(",", ":"), ensure_ascii=True).encode()

def sha_ok(value):
    return isinstance(value, str) and re.fullmatch(r"[a-f0-9]{40}", value) is not None

def digest_ok(value):
    return isinstance(value, str) and re.fullmatch(r"sha256:[a-f0-9]{64}", value) is not None

def positive(value):
    return type(value) is int and value > 0

def call(args, timeout=60, **kwargs):
    return subprocess.run(args, check=True, stdout=subprocess.PIPE,
                          stderr=subprocess.PIPE, timeout=timeout, **kwargs).stdout

def git(*args):
    return call(["git", *args])

def read_blob(commit, name):
    if not sha_ok(commit):
        raise ValueError("Invalid commit")
    raw = git("ls-tree", "-z", commit, "--", name)
    records = raw.rstrip(b"\0").split(b"\0")
    if len(records) != 1 or b"\t" not in records[0]:
        raise ValueError("Missing or ambiguous input")
    meta, path = records[0].split(b"\t", 1)
    mode, kind, oid = meta.decode().split()
    if mode != "100644" or kind != "blob" or path.decode() != name or not sha_ok(oid):
        raise ValueError("Not a regular reviewed file")
    data = git("cat-file", "blob", oid)
    if len(data) > 2 * 1024 * 1024:
        raise ValueError("Unexpected input size")
    return oid, data

def inputs(commit):
    result = {}
    for name in sorted((*REVIEWED, *CONTROL)):
        oid, data = read_blob(commit, name)
        result[name] = {"blob": oid, "sha256": sha256(data)}
    return result

def reviewed(manifest):
    return (set(manifest) == set(REVIEWED) | set(CONTROL) and
            all(manifest[p].get("blob") == oid for p, oid in REVIEWED.items()))

def environment():
    # Pin the upstream digest AND verify the architecture-specific local image ID.
    # Never substitute a mutable tag or a different image after pull failure.
    call(["docker", "pull", "--platform", "linux/amd64", IMAGE_DIGEST], timeout=240)
    image = json.loads(call(["docker", "image", "inspect", IMAGE_DIGEST]))[0]
    digests = sorted(d for d in image.get("RepoDigests", [])
                     if re.fullmatch(r"node@sha256:[a-f0-9]{64}", d))
    if (image.get("Architecture") != "amd64" or image.get("Os") != "linux" or
        image.get("Id") != IMAGE_ID or IMAGE_DIGEST not in digests):
        raise ValueError("Cannot establish immutable runtime image")
    cpu = pathlib.Path("/proc/cpuinfo").read_text().split("\n\n")[0]
    cpu_model = sorted(line.strip() for line in cpu.splitlines()
                       if line.split(":", 1)[0].strip() in
                       ("vendor_id", "cpu family", "model", "model name", "stepping", "flags"))
    if not cpu_model:
        raise ValueError("Unknown CPU profile")
    docker = json.loads(call(["docker", "version", "--format", "{{json .Server}}"]))
    return {"image_id": image["Id"], "image_digests": digests,
            "platform": "linux/amd64", "kernel": platform.release(),
            "architecture": platform.machine(), "cpu_profile": sha256(canonical(cpu_model)),
            "docker_server": {k: docker.get(k) for k in ("Version", "ApiVersion", "Os", "Arch", "KernelVersion")},
            "command": ARGS, "env": ENV, "container_flags": CONTAINER}

def valid_environment(e):
    return (isinstance(e, dict) and e.get("image_id") == IMAGE_ID and
            isinstance(e.get("image_digests"), list) and IMAGE_DIGEST in e["image_digests"] and
            all(isinstance(d, str) and re.fullmatch(r"node@sha256:[a-f0-9]{64}", d) for d in e["image_digests"]) and
            e.get("platform") == "linux/amd64" and e.get("architecture") == "x86_64" and
            isinstance(e.get("kernel"), str) and bool(e["kernel"]) and
            isinstance(e.get("cpu_profile"), str) and re.fullmatch(r"[a-f0-9]{64}", e["cpu_profile"]) is not None and
            isinstance(e.get("docker_server"), dict) and
            all(isinstance(e["docker_server"].get(k), str) and e["docker_server"][k] for k in
                ("Version", "ApiVersion", "Os", "Arch", "KernelVersion")) and
            e.get("command") == ARGS and e.get("env") == ENV and e.get("container_flags") == CONTAINER)

def parse_result(raw):
    values = {}
    for key in ("tests", "pass", "fail", "cancelled", "skipped", "todo"):
        matches = re.findall(r"^# " + key + r" (\d+)$", raw, re.M)
        if len(matches) != 1:
            raise ValueError("Incomplete test summary")
        values[key] = int(matches[0])
    if not valid_result(values):
        raise ValueError("Tests incomplete or unsuccessful")
    return values

def valid_result(v):
    return (isinstance(v, dict) and set(v) == {"tests", "pass", "fail", "cancelled", "skipped", "todo"} and
            all(type(n) is int and n >= 0 for n in v.values()) and
            v["tests"] >= 14 and v["tests"] == v["pass"] and
            all(v[k] == 0 for k in ("fail", "cancelled", "skipped", "todo")))

def execute_test(commit, manifest, env):
    # No repository metadata, GitHub token, network or unreviewed host file is mounted.
    with tempfile.TemporaryDirectory(prefix="g-event-proof-") as directory:
        root = pathlib.Path(directory)
        root.chmod(0o755)
        for name in REVIEWED:
            oid, data = read_blob(commit, name)
            if manifest[name] != {"blob": oid, "sha256": sha256(data)}:
                raise ValueError("Input changed")
            p = root / name
            p.parent.mkdir(parents=True, exist_ok=True)
            p.parent.chmod(0o755)
            p.write_bytes(data)
            p.chmod(0o644)
        raw = call(["docker", "run", "--rm", *CONTAINER,
                    "--mount", "type=bind,src=" + str(root) + ",dst=/input,readonly",
                    env["image_id"], "-i", *ENV, *ARGS], timeout=180).decode("utf-8")
        print(raw)
        return parse_result(raw)

def gh(path, raw=False):
    data = call(["gh", "api", "--hostname", "github.com", "repos/" + REPO + "/" + path], timeout=15)
    return data if raw else json.loads(data)

def read_proof_zip(data, digest):
    if not digest_ok(digest) or len(data) > 128 * 1024 or "sha256:" + sha256(data) != digest:
        raise ValueError("Artifact digest/size mismatch")
    with zipfile.ZipFile(io.BytesIO(data)) as archive:
        entries = archive.infolist()
        if len(entries) != 1 or entries[0].filename != "proof.json" or entries[0].file_size > 64 * 1024:
            raise ValueError("Unexpected proof archive")
        return json.loads(archive.read(entries[0]))

def timestamp(s):
    v = dt.datetime.fromisoformat(s.replace("Z", "+00:00"))
    if v.tzinfo is None:
        raise ValueError("Missing timestamp timezone")
    return v

def decision(current, source, run, jobs, artifacts, proof, source_manifest, ancestor, now):
    """Only trusted, independently fetched inputs reach this predicate."""
    def deny(reason):
        return {"mode": "fresh", "reason": reason}
    try:
        if (not sha_ok(current["sha"]) or not sha_ok(source) or source == current["sha"] or
            not ancestor or current["repository"] != REPO or current["check"] != CHECK or
            current["branch"] != BRANCH or current["attempt"] != 1 or
            not positive(current["run_id"]) or current["run_id"] == run["id"]):
            return deny("Candidate/source identity or ancestry mismatch")
        if (run["repository"]["full_name"] != REPO or run["head_repository"]["full_name"] != REPO or
            run["path"] != WORKFLOW or run["head_branch"] != BRANCH or run["event"] != "push" or
            run["head_sha"] != source or run["status"] != "completed" or run["conclusion"] != "success" or
            run["run_attempt"] != 1 or not positive(run["id"])):
            return deny("Source is not a trusted successful first-attempt pilot")
        age = now - timestamp(run["updated_at"])
        if age < dt.timedelta(0) or age > dt.timedelta(days=7):
            return deny("Source result outside freshness limit")
        if jobs["total_count"] != len(jobs["jobs"]) or len(jobs["jobs"]) != 1:
            return deny("Incomplete or unexpected source job list")
        j = jobs["jobs"][0]
        if (j["name"] != JOB or j["head_sha"] != source or j["run_id"] != run["id"] or
            j["run_attempt"] != 1 or j["status"] != "completed" or j["conclusion"] != "success" or
            not positive(j["id"])):
            return deny("Source job is not successful for the exact SHA")
        if artifacts["total_count"] != len(artifacts["artifacts"]):
            return deny("Incomplete artifact inventory")
        matches = [a for a in artifacts["artifacts"] if a["name"] == FRESH_ARTIFACT]
        if len(matches) != 1 or len(artifacts["artifacts"]) != 1:
            return deny("Missing/ambiguous fresh proof; reused proof chains forbidden")
        a = matches[0]
        if (a["expired"] is not False or not positive(a["id"]) or not positive(a["size_in_bytes"]) or
            a["size_in_bytes"] > 128 * 1024 or not digest_ok(a["digest"]) or
            a["workflow_run"]["id"] != run["id"] or a["workflow_run"]["head_sha"] != source):
            return deny("Artifact provenance/availability mismatch")
        if (proof["mode"] != "fresh" or proof["eligible"] is not True or proof["repository"] != REPO or
            proof["check"] != CHECK or proof["branch"] != BRANCH or proof["sha"] != source or
            proof["run_id"] != run["id"] or proof["attempt"] != 1 or not valid_result(proof["result"])):
            return deny("Not a fresh successful proof bound to source run")
        if (not reviewed(source_manifest) or not reviewed(current["inputs"]) or
            proof["inputs"] != source_manifest or source_manifest != current["inputs"] or
            proof["input_digest"] != sha256(canonical(source_manifest)) or
            current["input_digest"] != sha256(canonical(current["inputs"]))):
            return deny("Review, source files, tests, transitive closure or control files changed")
        if (not valid_environment(proof["environment"]) or not valid_environment(current["environment"]) or
            proof["environment"] != current["environment"]):
            return deny("Runtime image, host profile or execution conditions changed")
        return {"mode": "reused", "reason": "Verified exact reviewed inputs, runtime and authentic fresh source",
                "source_sha": source, "source_run": run["id"], "source_job": j["id"],
                "source_artifact": a["id"], "source_artifact_digest": a["digest"],
                "result": proof["result"]}
    except (KeyError, TypeError, ValueError, AttributeError, IndexError):
        return deny("Malformed or incomplete evidence")

def source_decision(current, source_id):
    if not positive(source_id):
        return {"mode": "fresh", "reason": "No selected source run"}
    try:
        endpoint = "actions/runs/" + str(source_id)
        run = gh(endpoint)
        if run.get("id") != source_id or not sha_ok(run.get("head_sha")):
            raise ValueError("Wrong source run")
        source = run["head_sha"]
        # Cheap prefilter: skip unrelated control revisions before artifact downloads.
        if source == current["sha"] or run.get("status") != "completed" or run.get("conclusion") != "success":
            raise ValueError("Source not eligible")
        manifest = inputs(source)
        if not reviewed(manifest) or manifest != current["inputs"]:
            return {"mode": "fresh", "reason": "Source inputs differ"}
        jobs = gh(endpoint + "/jobs?filter=latest&per_page=100")
        artifacts = gh(endpoint + "/artifacts?per_page=100")
        matches = [a for a in artifacts["artifacts"] if a["name"] == FRESH_ARTIFACT]
        if len(matches) != 1 or not positive(matches[0].get("id")):
            raise ValueError("No unique fresh artifact")
        a = matches[0]
        if not positive(a.get("size_in_bytes")) or a["size_in_bytes"] > 128 * 1024:
            raise ValueError("Unexpected source artifact size")
        proof = read_proof_zip(gh("actions/artifacts/" + str(a["id"]) + "/zip", raw=True), a.get("digest"))
        # Source inputs came from exact Git objects, not a caller-supplied manifest.
        ancestor = subprocess.run(["git", "merge-base", "--is-ancestor", source, current["sha"]],
                                  stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL).returncode == 0
        again = gh(endpoint)
        if run != again or artifacts != gh(endpoint + "/artifacts?per_page=100"):
            raise ValueError("Source run or artifacts changed during verification")
        return decision(current, source, run, jobs, artifacts, proof, manifest,
                        ancestor, dt.datetime.now(dt.timezone.utc))
    except (OSError, subprocess.SubprocessError, ValueError, KeyError, TypeError,
            AttributeError, IndexError, zipfile.BadZipFile):
        return {"mode": "fresh", "reason": "Source proof unavailable, invalid, or changed; fail closed"}

def discover_sources(current, get=gh):
    # Bounded discovery: only completed successful runs of this exact workflow and branch.
    # A partial page is sufficient for finding a match, never a proof of absence.
    query = urlencode({"branch": BRANCH, "event": "push", "status": "success", "per_page": MAX_SOURCES})
    data = get("actions/workflows/ci-result-reuse.yml/runs?" + query)
    runs = data["workflow_runs"]
    if not isinstance(runs, list) or len(runs) > MAX_SOURCES:
        raise ValueError("Invalid source pool")
    ids = []
    for r in runs:
        if (isinstance(r, dict) and positive(r.get("id")) and r["id"] != current["run_id"] and
            r.get("head_sha") != current["sha"] and r.get("head_branch") == BRANCH and
            r.get("path") == WORKFLOW and r.get("status") == "completed" and
            r.get("conclusion") == "success" and r.get("event") == "push" and
            r.get("run_attempt") == 1 and r["id"] not in ids):
            ids.append(r["id"])
    return ids

def choose_source(current, selector, discover=discover_sources, verify=source_decision):
    # Never launch a new CI job to search for a suitable CPU. Use existing evidence only.
    if selector == {"mode": "fresh"}:
        return {"mode": "fresh", "reason": "Explicit fresh proof requested", "checked_sources": []}
    if selector != {"mode": "auto"}:
        return {"mode": "fresh", "reason": "Unknown selector; no reuse", "checked_sources": []}
    try:
        ids = discover(current)
        if (not isinstance(ids, list) or len(ids) > MAX_SOURCES or
            not all(positive(i) and i != current["run_id"] for i in ids) or
            len(set(ids)) != len(ids)):
            raise ValueError("Invalid pool identifiers")
    except (OSError, subprocess.SubprocessError, ValueError, KeyError, TypeError, AttributeError):
        return {"mode": "fresh", "reason": "Source pool unavailable; fail closed", "checked_sources": []}
    checked = []
    for i in ids:
        result = verify(current, i)
        checked.append({"run_id": i, "mode": result["mode"], "reason": result["reason"]})
        if result["mode"] == "reused":
            return {**result, "checked_sources": checked}
    return {"mode": "fresh", "reason": "No existing proof matches all inputs and exact environment",
            "checked_sources": checked}

def main():
    commit = os.environ["GITHUB_SHA"]
    branch = os.environ["GITHUB_REF_NAME"]
    run_id = int(os.environ["GITHUB_RUN_ID"])
    attempt = int(os.environ["GITHUB_RUN_ATTEMPT"])
    if (os.environ["GITHUB_REPOSITORY"] != REPO or branch != BRANCH or
        os.environ["GITHUB_EVENT_NAME"] != "push" or attempt != 1 or
        git("rev-parse", "HEAD").decode().strip() != commit):
        raise ValueError("Pilot only on its dedicated first-attempt push branch")
    if pathlib.Path(__file__).read_bytes() != read_blob(commit, "tools/ci_result_reuse.py")[1]:
        raise ValueError("Executing script differs from exact candidate")
    manifest = inputs(commit)
    env = environment()
    if not valid_environment(env):
        raise ValueError("Incomplete current runtime identity")
    current = {"repository": REPO, "check": CHECK, "branch": branch, "sha": commit,
               "run_id": run_id, "attempt": attempt, "inputs": manifest,
               "input_digest": sha256(canonical(manifest)), "environment": env}
    selector = {"mode": "auto"}
    if pathlib.Path(SELECTOR).is_file():
        try:
            selector = json.loads(read_blob(commit, SELECTOR)[1])
        except (ValueError, KeyError, TypeError, subprocess.SubprocessError):
            selector = None
    choice = choose_source(current, selector)
    if choice["mode"] == "fresh":
        result = execute_test(commit, manifest, env)
        proof = {**current, **choice, "eligible": reviewed(manifest), "result": result}
    else:
        proof = {**current, **choice, "eligible": False}
    output = pathlib.Path(os.environ["RUNNER_TEMP"]) / "g-event-proof" / "proof.json"
    output.parent.mkdir(exist_ok=False)
    output.write_bytes(canonical(proof) + b"\n")
    with open(os.environ["GITHUB_OUTPUT"], "a") as out:
        out.write("mode=" + proof["mode"] + "\n")
    print(json.dumps({k: proof[k] for k in ("mode", "reason", "sha", "input_digest", "result", "checked_sources")}, ensure_ascii=False))
    if proof["mode"] == "reused":
        print("REUSED evidence from SHA", proof["source_sha"], "run", proof["source_run"],
              "- NOT a new test execution and NOT release approval")

if __name__ == "__main__":
    main()
