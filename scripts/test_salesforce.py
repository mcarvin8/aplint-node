import unittest

from salesforce import apex_selectors, differences, validate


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

    def test_equal_totals_can_hide_differences(self):
        self.assertEqual(differences({"A": 2, "B": 1}, {"B": 1, "C": 2}), {"A": 2, "C": -2})
