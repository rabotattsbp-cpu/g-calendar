import datetime as dt
import io
import json
import unittest
import zipfile
from copy import deepcopy
from tools import ci_result_reuse as m

SRC="a"*40
DST="b"*40
NOW=dt.datetime(2026,12,10,12,tzinfo=dt.timezone.utc)
def fixture():
    files={p:{"blob":oid,"sha256":"1"*64} for p,oid in m.REVIEWED.items()}
    files.update({p:{"blob":"c"*40,"sha256":"2"*64} for p in m.CONTROL})
    env={"image_id":"sha256:"+"d"*64,"image_digests":["node@sha256:"+"e"*64],
         "platform":"linux/amd64","kernel":"6.8.0","architecture":"x86_64",
         "cpu_profile":"f"*64,"docker_server":{k:"verified" for k in
         ("Version","ApiVersion","Os","Arch","KernelVersion")},
         "command":m.ARGS,"env":m.ENV,"container_flags":m.CONTAINER}
    current={"repository":m.REPO,"check":m.CHECK,"branch":m.BRANCH,"sha":DST,
             "run_id":22,"attempt":1,"inputs":deepcopy(files),
             "input_digest":m.sha256(m.canonical(files)),"environment":deepcopy(env)}
    run={"id":11,"repository":{"full_name":m.REPO},"head_repository":{"full_name":m.REPO},
         "path":m.WORKFLOW,"head_branch":m.BRANCH,"event":"push","head_sha":SRC,
         "status":"completed","conclusion":"success","run_attempt":1,"updated_at":"2026-12-10T11:00:00Z"}
    jobs={"total_count":1,"jobs":[{"id":33,"name":m.JOB,"head_sha":SRC,"run_id":11,
          "run_attempt":1,"status":"completed","conclusion":"success"}]}
    artifacts={"total_count":1,"artifacts":[{"id":44,"name":m.FRESH_ARTIFACT,"expired":False,
               "size_in_bytes":100,"digest":"sha256:"+"3"*64,
               "workflow_run":{"id":11,"head_sha":SRC}}]}
    proof={**deepcopy(current),"sha":SRC,"run_id":11,"mode":"fresh","eligible":True,
           "result":{"tests":14,"pass":14,"fail":0,"cancelled":0,"skipped":0,"todo":0}}
    return [current,SRC,run,jobs,artifacts,proof,files,True,NOW]
class ReuseTest(unittest.TestCase):
    def deny(self,f):
        self.assertEqual(m.decision(*f)["mode"],"fresh")
    def test_exact_inputs_different_sha(self):
        r=m.decision(*fixture())
        self.assertEqual(r["mode"],"reused")
        self.assertEqual((r["source_sha"],r["source_run"],r["source_job"],r["source_artifact"]),(SRC,11,33,44))
    def test_ancestor_and_distinct_candidate(self):
        for index,value in [(1,DST),(7,False)]:
            f=fixture();f[index]=value;self.deny(f)
        f=fixture();f[0]["run_id"]=11;self.deny(f)
    def test_changes_in_every_reviewed_dependency_and_control(self):
        for p in (*m.REVIEWED,*m.CONTROL):
            f=fixture();f[0]["inputs"][p]["sha256"]="9"*64
            f[0]["input_digest"]=m.sha256(m.canonical(f[0]["inputs"]));self.deny(f)
    def test_unreviewed_new_blob_even_if_equal(self):
        f=fixture();p=next(iter(m.REVIEWED))
        for manifest in (f[0]["inputs"],f[5]["inputs"],f[6]):
            manifest[p]["blob"]="e"*40
        f[0]["input_digest"]=f[5]["input_digest"]=m.sha256(m.canonical(f[6]));self.deny(f)
    def test_source_manifest_forgery(self):
        f=fixture();f[5]["inputs"][next(iter(m.REVIEWED))]["sha256"]="a"*64;self.deny(f)
        f=fixture();f[5]["input_digest"]="0"*64;self.deny(f)
    def test_environment_changes(self):
        for k in ("image_id","image_digests","kernel","cpu_profile","docker_server","env","container_flags","command","architecture"):
            f=fixture();f[0]["environment"][k]="changed";self.deny(f)
    def test_incomplete_env_even_if_same(self):
        f=fixture()
        for i in (0,5): f[i]["environment"].pop("kernel")
        self.deny(f)
    def test_source_run_provenance(self):
        for patch in ({"head_sha":DST},{"conclusion":"failure"},{"status":"in_progress"},{"run_attempt":2},
                      {"event":"pull_request"},{"path":"other.yml"},{"head_branch":"other"},
                      {"head_repository":{"full_name":"other/repo"}},{"repository":{"full_name":"other/repo"}}):
            f=fixture();f[2].update(patch);self.deny(f)
    def test_job_identity_and_pagination(self):
        for patch in ({"head_sha":DST},{"run_id":99},{"conclusion":"failure"},{"run_attempt":2},{"name":"other"}):
            f=fixture();f[3]["jobs"][0].update(patch);self.deny(f)
        f=fixture();f[3]["total_count"]=2;self.deny(f)
    def test_artifact_provenance_and_expiration(self):
        for patch in ({"expired":True},{"digest":"bad"},{"size_in_bytes":0},{"workflow_run":{"id":99,"head_sha":SRC}},
                      {"workflow_run":{"id":11,"head_sha":DST}},{"name":"calendar-event-proof-reused"}):
            f=fixture();f[4]["artifacts"][0].update(patch);self.deny(f)
        f=fixture();f[4]["total_count"]=2;self.deny(f)
    def test_no_reuse_chains_or_wrong_candidate(self):
        for patch in ({"mode":"reused"},{"eligible":False},{"sha":DST},{"run_id":22},{"attempt":2},{"check":"other"}):
            f=fixture();f[5].update(patch);self.deny(f)
    def test_stale_and_future_evidence(self):
        for stamp in ("2026-11-01T11:00:00Z","2026-12-11T11:00:00Z","bad"):
            f=fixture();f[2]["updated_at"]=stamp;self.deny(f)
    def test_result_must_not_hide_skipped_or_failed_tests(self):
        for patch in ({"fail":1},{"skipped":1},{"todo":1},{"cancelled":1},{"pass":13},{"tests":0,"pass":0}):
            f=fixture();f[5]["result"].update(patch);self.deny(f)
    def test_missing_fields(self):
        for i,key in ((0,"inputs"),(2,"repository"),(3,"jobs"),(4,"artifacts"),(5,"result")):
            f=fixture();f[i].pop(key);self.deny(f)
    def test_tap_summary(self):
        raw="# tests 14\n# pass 14\n# fail 0\n# cancelled 0\n# skipped 0\n# todo 0\n"
        self.assertEqual(m.parse_result(raw)["pass"],14)
        for bad in (raw.replace("# skipped 0","# skipped 1"),raw.replace("# tests 14\n",""),raw+"# pass 14\n"):
            with self.assertRaises(ValueError): m.parse_result(bad)
    def test_archive_digest_and_single_safe_file(self):
        def z(name):
            buf=io.BytesIO()
            with zipfile.ZipFile(buf,"w") as a:a.writestr(name,json.dumps({"ok":True}))
            return buf.getvalue()
        data=z("proof.json")
        self.assertEqual(m.read_proof_zip(data,"sha256:"+m.sha256(data)),{"ok":True})
        with self.assertRaises(ValueError):m.read_proof_zip(data,"sha256:"+"0"*64)
        bad=z("../proof.json")
        with self.assertRaises(ValueError):m.read_proof_zip(bad,"sha256:"+m.sha256(bad))
if __name__=="__main__":unittest.main()
