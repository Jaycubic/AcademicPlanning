import csv
import io
import unittest

from students_major_minor_email_import import (
    make_batch,
    parse_student_csv,
    resolve_environment_path,
)


HEADERS = [
    "Program Status",
    "Student Number",
    "Contact: Full Name",
    "Contact: Primary Contact Type",
    "Contact Email",
    "Contact: Major",
    "Contact: Minor",
    "Contact: Second Major",
    "Discipline Selection Approval",
    "Major",
    "Minor",
    "Discipline Option: Discipline Option Name",
    "Discipline Description",
    "Program Discipline: Degree Awarded",
    "Program Discipline: Degree Awarded (3YR Program)",
    "Degree",
    "GPA",
    "Program Plan: Program Plan Name",
]


def csv_bytes(rows):
    output = io.StringIO()
    writer = csv.writer(output)
    writer.writerow(HEADERS)
    writer.writerows(rows)
    return output.getvalue().encode("utf-8")


class StudentsMajorMinorEmailImportTests(unittest.TestCase):
    def test_builds_batch_code_from_parenthetical_code_and_year(self):
        self.assertEqual(make_batch("Undergraduate Program (UGLE) 2024"), "UGLE2024")
        self.assertEqual(make_batch("Bachelor of Design (DES) 2023 - 2027"), "BDES2023")
        self.assertEqual(make_batch("Bachelor of Design (BDES) 2023"), "BDES2023")

    def test_imports_only_student_contact_rows_and_ignores_report_footer(self):
        student = [
            "Current",
            "230001",
            "Student Example",
            "Student",
            "student@example.edu",
            "Computer Science",
            "Mathematics",
            "Data Science",
            "Approved",
            "Ignored Major",
            "Ignored Minor",
            "Computing",
            "Computing description",
            "",
            "",
            "BA",
            "3.50",
            "Undergraduate Program (UGLE) 2024",
        ]
        alumni = student.copy()
        alumni[1] = "230002"
        alumni[3] = "Alumni"
        result = parse_student_csv(csv_bytes([
            student,
            alumni,
            ["PE with Major & Minor with email (AMS)"],
            ["Confidential Information - Do Not Distribute"],
        ]))

        self.assertEqual(len(result), 1)
        self.assertEqual(result[0]["student_id"], "230001")
        self.assertEqual(result[0]["major"], "Computer Science")
        self.assertEqual(result[0]["secondary_major"], "Data Science")
        self.assertEqual(result[0]["minor"], "Mathematics")
        self.assertEqual(result[0]["discipline_selection_approval"], "Approved")
        self.assertEqual(result[0]["batch"], "UGLE2024")
        self.assertEqual(str(result[0]["cgpa"]), "3.50")

    def test_deduplicates_student_ids_keeping_last_occurrence(self):
        student1 = [
            "Current", "230001", "Student Initial", "Student", "student@example.edu",
            "Computer Science", "Mathematics", "", "", "", "", "Computing", "",
            "", "", "BA", "3.00", "Undergraduate Program (UGLE) 2024",
        ]
        student2 = [
            "Current", "230001", "Student Final", "Student", "student@example.edu",
            "Data Science", "Mathematics", "", "", "", "", "Computing", "",
            "", "", "BA", "3.80", "Undergraduate Program (UGLE) 2024",
        ]
        result = parse_student_csv(csv_bytes([student1, student2]))
        self.assertEqual(len(result), 1)
        self.assertEqual(result[0]["student_name"], "Student Final")
        self.assertEqual(result[0]["major"], "Data Science")

    def test_make_batch_extracts_code_and_year(self):
        self.assertEqual(make_batch("Undergraduate Program (UGLE) 2024"), "UGLE2024")
        self.assertEqual(make_batch("UGLE 2023"), "UGLE2023")
        self.assertIsNone(make_batch(None))
        self.assertIsNone(make_batch(""))
        self.assertIsNone(make_batch("Undergraduate Program without year or code"))

    def test_drops_records_with_blank_or_invalid_batch(self):
        valid_student = [
            "Current", "230001", "Valid Student", "Student", "valid@example.edu",
            "Computer Science", "Mathematics", "", "", "", "", "Computing", "",
            "", "", "BA", "3.50", "Undergraduate Program (UGLE) 2024",
        ]
        no_plan_student = [
            "Current", "230952", "Kirti Kamuni", "Student", "kirti.kamuni@flame.edu.in",
            "Advertising and Branding", "Digital Marketing and Communications", "", "", "", "",
            "", "", "", "", "", "", "",
        ]
        invalid_plan_student = [
            "Current", "230953", "Other Student", "Student", "other@flame.edu.in",
            "Economics", "", "", "", "", "", "", "", "", "", "", "", "Invalid Plan Name",
        ]
        result = parse_student_csv(csv_bytes([valid_student, no_plan_student, invalid_plan_student]))
        self.assertEqual(len(result), 1)
        self.assertEqual(result[0]["student_id"], "230001")
        self.assertEqual(result[0]["batch"], "UGLE2024")

    def test_uses_server_dotenv_independent_of_working_directory(self):
        from pathlib import Path

        expected = Path(__file__).resolve().parents[1] / ".env"
        self.assertEqual(resolve_environment_path(), expected)


if __name__ == "__main__":
    unittest.main()
