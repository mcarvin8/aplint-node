import unittest

from salesforce import apex_selectors, appexchange_selectors, differences, validate


class ReportTests(unittest.TestCase):
    def setUp(self):
        self.report = {
            "versions": {"pmd": "0.46.0"},
            "violations": [],
            "violationCounts": {"total": 0},
        }

    def test_clean_scan(self):
        self.assertEqual(validate(self.report, ["pmd:Apex"]), 0)

    def test_missing_combined_engine(self):
        with self.assertRaises(ValueError):
            validate(self.report, ["pmd:Apex", "flow"])

    def test_missing_runtime(self):
        self.report["versions"]["pmd"] = "unknown"
        with self.assertRaises(ValueError):
            validate(self.report, ["pmd:Apex"])

    def test_error_counted_as_finding(self):
        self.report["violations"].append({"engine": "pmd", "rule": "UninstantiableEngineError"})
        self.report["violationCounts"]["total"] = 1
        with self.assertRaises(ValueError):
            validate(self.report, ["pmd:Apex"])

class ComparisonTests(unittest.TestCase):
    def test_inventory(self):
        xml = '<ruleset xmlns="urn:pmd"><rule ref="category/apex/design.xml/UnusedMethod"/></ruleset>'
        self.assertEqual(apex_selectors(xml), ["pmd:UnusedMethod"])
        with self.assertRaises(ValueError):
            apex_selectors("<ruleset/>")

    def test_appexchange_selectors(self):
        inventory = [{"name": "ApexDoc", "category": "documentation"},
                     {"name": "AvoidGlobalInstallUninstallHandlers", "category": "appexchange"}]
        self.assertEqual(appexchange_selectors(inventory), ["pmd:AvoidGlobalInstallUninstallHandlers"])
        with self.assertRaises(ValueError):
            appexchange_selectors(inventory[:1])

    def test_case_scopes(self):
        from salesforce import CASES, expand_case

        extra = "pmd:AvoidGlobalInstallUninstallHandlers"
        cases = {case[0]: expand_case(case, [extra]) for case in CASES}
        self.assertEqual(cases["AppExchange"][3:], (("--select", "appexchange"), [extra]))
        self.assertEqual(cases["Combined"][3], ("--ignore", "lwc"))
        self.assertCountEqual(cases["Combined"][4], ["pmd:Apex", "flow", "regex", extra])
        for label in ("Single class", "Apex", "Large Apex"):
            self.assertEqual(cases[label][3:], (("--ignore", "flow,regex,appexchange,lwc"), ["pmd:Apex"]))

    def test_equal_totals_can_hide_differences(self):
        self.assertEqual(differences({"A": 2, "B": 1}, {"B": 1, "C": 2}), {"A": 2, "C": -2})


class StartupTests(unittest.TestCase):
    def test_samples_exclude_warmups(self):
        from unittest.mock import patch
        from salesforce import startup

        with patch("salesforce.version", return_value="aplint 1"), patch("salesforce.subprocess.run") as run:
            samples = startup(3, "aplint 1")
            self.assertEqual(run.call_count, 16)
            self.assertEqual(len(samples), 4)
            self.assertTrue(all(len(values) == 3 for values in samples.values()))
            with self.assertRaises(ValueError):
                startup(1, "aplint 2")


class ConsistencyTests(unittest.TestCase):
    def run_series(self, counts):
        from pathlib import Path
        from tempfile import TemporaryDirectory
        from unittest.mock import patch
        from salesforce import benchmark

        with TemporaryDirectory() as directory, patch("salesforce.version", return_value="sha"), \
                patch("salesforce.measure") as measure, patch("builtins.print"):
            root = Path(directory)
            measure.side_effect = [({"Example": count}, i, 10, None) for i, count in enumerate(counts)]
            return benchmark(("Apex", ".", None, (), ["pmd:Apex"]), root, 1, root, None)

    def test_sf_retry_replaces_entire_series(self):
        row = self.run_series([1, 2, 3, 1, 2, 2, 1])
        self.assertEqual(row["attempts"], 2)
        self.assertEqual(row["node"]["ms"], [6])
        self.assertEqual(row["sf"]["ms"], [5])

    def test_persistent_sf_mismatch_fails_with_rule(self):
        from salesforce import SalesforceCountMismatch
        with self.assertRaisesRegex(SalesforceCountMismatch, "Example"):
            self.run_series([1, 2, 3, 1, 2, 3])

    def test_node_mismatch_fails_immediately(self):
        with self.assertRaisesRegex(ValueError, "node sample 1"):
            self.run_series([1, 2, 2, 3])
