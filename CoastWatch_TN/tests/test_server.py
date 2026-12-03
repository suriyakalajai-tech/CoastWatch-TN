import importlib.util, pathlib, unittest, threading, urllib.request, json, sys
ROOT=pathlib.Path(__file__).resolve().parents[1]
spec=importlib.util.spec_from_file_location("coastwatch_server",ROOT/"server.py")
cw=importlib.util.module_from_spec(spec);sys.modules[spec.name]=cw;spec.loader.exec_module(cw)
cw.DB=ROOT/"tests"/"test_runtime.sqlite3"
cw.GEO_DB=ROOT/"tests"/"test_runtime_geo.sqlite3"

class RegistryTests(unittest.TestCase):
    def test_all_38_districts_and_unique_ids(self):
        self.assertEqual(len(cw.DISTRICT_REGISTRY),38)
        self.assertEqual(len({d["id"] for d in cw.DISTRICT_REGISTRY}),38)
    def test_14_coastal_districts(self):
        self.assertEqual(sum(d["coastal"] for d in cw.DISTRICT_REGISTRY),14)
    def test_scenario_levels(self):
        self.assertEqual(cw.SCENARIO_LEVELS,["0.5m","1.0m","1.5m","2.0m"])
    def test_coastal_location_lookup(self):
        self.assertIsNotNone(cw._coastal_location("chennai"))
        self.assertIsNone(cw._coastal_location("coimbatore"))

class CalculationTests(unittest.TestCase):
    def test_ahp_reciprocal_matrix(self):
        r=cw.compute_ahp([[1,2],[0.5,1]])
        self.assertAlmostEqual(sum(r["weights"]),1,places=3)
    def test_ahp_rejects_nonreciprocal(self):
        with self.assertRaises(ValueError): cw.compute_ahp([[1,2],[1,1]])
    def test_topsis(self):
        r=cw.compute_topsis([[1,3],[2,2],[3,1]],[0.5,0.5],[True,False])
        self.assertEqual(len(r["scores"]),3)
        self.assertEqual(len(r["ranking"]),3)
    def test_topsis_rejects_dimension_mismatch(self):
        with self.assertRaises(ValueError): cw.compute_topsis([[1,2]],[1],[True])

class APITests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.httpd=cw.ThreadingHTTPServer(("127.0.0.1",0),cw.CoastWatchHandler)
        cls.thread=threading.Thread(target=cls.httpd.serve_forever,daemon=True);cls.thread.start()
        cls.base=f"http://127.0.0.1:{cls.httpd.server_port}"
    @classmethod
    def tearDownClass(cls):
        cls.httpd.shutdown();cls.httpd.server_close();cls.thread.join(timeout=2)
        for p in (cw.DB,cw.GEO_DB):
            try: p.unlink()
            except FileNotFoundError: pass
    def get_json(self,path):
        with urllib.request.urlopen(self.base+path,timeout=5) as r:return json.loads(r.read())
    def test_health(self): self.assertEqual(self.get_json("/api/health")["status"],"ok")
    def test_core_pages_serve(self):
        for page in ["index.html","scenario.html","map.html","live.html","comparison.html","ahp.html","topsis.html","reports.html","login.html","admin.html"]:
            with urllib.request.urlopen(self.base+"/"+page,timeout=5) as r:
                self.assertEqual(r.status,200)
    def test_register_and_login(self):
        payload=json.dumps({"username":"cw_test_user","email":"cw_test@example.invalid","password":"TestPass!2026"}).encode()
        req=urllib.request.Request(self.base+"/api/register",data=payload,headers={"Content-Type":"application/json"})
        with urllib.request.urlopen(req,timeout=5) as r:
            body=json.loads(r.read());self.assertTrue(body["ok"])
            cookie=r.headers.get("Set-Cookie","")
            self.assertIn("HttpOnly",cookie)
        login_payload=json.dumps({"username":"cw_test_user","password":"TestPass!2026"}).encode()
        req=urllib.request.Request(self.base+"/api/login",data=login_payload,headers={"Content-Type":"application/json"})
        with urllib.request.urlopen(req,timeout=5) as r:self.assertTrue(json.loads(r.read())["ok"])
    def test_district_api(self): self.assertEqual(self.get_json("/api/districts")["count"],38)
    def test_scenario_status_has_all_districts(self):
        x=self.get_json("/api/impact?scenario=1.0m")
        self.assertEqual(len(x["data"]),38)
        self.assertTrue(x["simulation"])
        self.assertTrue(all(d["data_type"] == "LOCAL DATABASE SIMULATION" for d in x["data"]))
        self.assertTrue(all(d["affected_km2"] >= 0 for d in x["data"]))
        self.assertEqual(sum(d["coastal"] for d in x["data"]),14)
    def test_local_geospatial_database_bootstrap(self):
        x=self.get_json("/api/geospatial/bootstrap")
        self.assertEqual(x["database"],"CoastWatch TN Local Geospatial Database")
        self.assertEqual(len(x["districts"]),38)
        self.assertEqual(len(x["locations"]),14)
        self.assertEqual(x["terrain"]["width"],180)
        self.assertEqual(len(x["terrain"]["cells"]),180*108)
        self.assertFalse(x["external_sources"])
    def test_all_38_bundled_district_boundaries_are_served(self):
        x=self.get_json("/api/geospatial/boundaries")
        self.assertEqual(x["type"],"FeatureCollection")
        self.assertEqual(x["count"],38)
        self.assertEqual(len(x["features"]),38)
        self.assertTrue(all(f.get("geometry",{}).get("type") in ("Polygon","MultiPolygon") for f in x["features"]))
        self.assertEqual(len({(f.get("properties") or {}).get("name") or (f.get("properties") or {}).get("dtname") for f in x["features"]}),38)
    def test_arabian_sea_mask_is_limited_to_far_southern_west_coast(self):
        cw.seed_geospatial_database()
        with cw.geo_db() as conn:
            geo=cw._grid_geography(cw._load_boundary_features(conn))
        width,height=180,108
        southern=[]
        for y in range(int(height*.92),height):
            land_x=[x for x in range(width) if geo["land"][y][x]]
            if land_x and land_x[0]>0:
                southern.append((y,land_x[0]-1))
        self.assertTrue(southern,"Expected a southern west-facing ocean edge near Kanyakumari")
        self.assertTrue(any(geo["sea"][y][x] for y,x in southern))
        western_exterior=[y for y in range(height//4,int(height*.8)) if not geo["land"][y][0]]
        self.assertTrue(western_exterior,"Expected western exterior cells in the grid")
        self.assertFalse(any(geo["sea"][y][0] for y in western_exterior),"Western inland state borders must not be marked as ocean")

    def test_repeated_scenario_requests_reuse_cached_raster(self):
        first=cw.database_impact(1.25)
        second=cw.database_impact(1.25)
        self.assertEqual(first["run_id"],second["run_id"])
        with cw.geo_db() as conn:
            count=conn.execute("SELECT COUNT(*) FROM scenario_runs WHERE water_level_m=1.25").fetchone()[0]
        self.assertEqual(count,1)

    def test_boundary_grid_scenario_matches_district_totals(self):
        x=self.get_json("/api/impact?scenario=1.5m")
        self.assertEqual(len(x["data"]),38)
        self.assertEqual(len(x["wet_cells"]),x["connected_land_cells"])
        self.assertEqual(sum(d["inundated_grid_cells"] for d in x["data"]),x["connected_land_cells"])
        self.assertTrue(all(d["district_grid_cells"]>=d["inundated_grid_cells"]>=0 for d in x["data"]))
        self.assertAlmostEqual(sum(d["affected_km2"] for d in x["data"]),x["summary"]["affected_area_km2"],places=2)
        self.assertTrue(all("BOUNDARY-ALIGNED GRID" in d["model_method"] for d in x["data"]))
    def test_scenario_results_are_persisted_in_geo_database(self):
        self.get_json("/api/impact?scenario=1.5m")
        with cw.geo_db() as conn:
            self.assertEqual(conn.execute("SELECT COUNT(*) FROM geo_districts").fetchone()[0],38)
            self.assertGreaterEqual(conn.execute("SELECT COUNT(*) FROM scenario_runs").fetchone()[0],1)
            self.assertEqual(conn.execute("SELECT COUNT(*) FROM scenario_district_results").fetchone()[0] % 38,0)
    def test_inland_reference_districts_do_not_receive_coastal_inundation(self):
        result=cw.database_impact(2.0)
        rows={d["name"]:d for d in result["data"]}
        for row in result["data"]:
            if not row["coastal"]:
                self.assertEqual(row["affected_km2"],0.0,row["name"]+" should remain outside direct coastal inundation scope")

    def test_scenario_area_increases_with_water_level(self):
        a=self.get_json("/api/impact?scenario=0.5m")["summary"]["affected_area_km2"]
        b=self.get_json("/api/impact?scenario=1.0m")["summary"]["affected_area_km2"]
        c=self.get_json("/api/impact?scenario=2.0m")["summary"]["affected_area_km2"]
        self.assertLess(a,b);self.assertLess(b,c)
    def test_simulated_live_data_endpoints(self):
        self.assertTrue(self.get_json("/api/live/conditions?district=chennai")["simulation"])
        self.assertTrue(self.get_json("/api/live/elevation?district=chennai")["simulation"])
        facilities=self.get_json("/api/live/facilities?district=chennai&category=hospital")
        self.assertTrue(facilities["simulation"])
        self.assertTrue(all(x["tags"]["amenity"]=="hospital" for x in facilities["data"]["elements"]))
    def test_invalid_scenario_rejected(self):
        with self.assertRaises(Exception): self.get_json("/api/impact?scenario=9m")
    def test_custom_scenario_validation(self):
        self.assertEqual(len(self.get_json("/api/impact?scenario=custom&level=0.8")["data"]),38)
        with self.assertRaises(Exception): self.get_json("/api/impact?scenario=custom&level=0")
    def test_pdf_export(self):
        for path in ["/api/report.pdf?scenario=1.0m","/api/report.pdf?scenario=custom&level=0.8"]:
            with urllib.request.urlopen(self.base+path) as r:
                payload=r.read()
                self.assertEqual(r.headers.get_content_type(),"application/pdf")
                self.assertTrue(payload.startswith(b"%PDF"))
    def test_csv_export(self):
        with urllib.request.urlopen(self.base+"/api/export/districts.csv?scenario=2.0m") as r:
            payload=r.read().decode("utf-8-sig")
            self.assertIn("name",payload.lower())
            import csv, io
            rows=list(csv.DictReader(io.StringIO(payload)))
            self.assertEqual(len(rows),38)
            self.assertTrue(all(float(row["scenario_level_m"])==2.0 for row in rows))

if __name__=="__main__":unittest.main()
