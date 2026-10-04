# Planning Grid API Smoke Test (Phase 4)

This script contains curl commands with sample request bodies to test and verify all Phase 4 endpoints.
Set your JWT token and Cycle/Offering/Section IDs before running.

```bash
export BASE_URL="http://127.0.0.1:5000/api/planning"
export TOKEN="YOUR_ADMIN_JWT_TOKEN"
export CYCLE_ID=1
export OFFERING_ID=91
export SECTION_PK=5512
```

---

## 1. Read Endpoints

### 1.1 List Offerings (with pagination & filters)
```bash
curl -s -X GET "${BASE_URL}/cycles/${CYCLE_ID}/offerings?page=1&limit=10&sortField=gap&sortDir=DESC&has_sections=true" \
  -H "Authorization: Bearer ${TOKEN}" | python3 -m json.tool
```

### 1.2 List Sections (Excel-shaped Grid)
```bash
curl -s -X GET "${BASE_URL}/cycles/${CYCLE_ID}/sections?page=1&limit=20&faculty_status=tbd,assigned&sortField=course_code&sortDir=ASC" \
  -H "Authorization: Bearer ${TOKEN}" | python3 -m json.tool
```

### 1.3 Filter Dropdown Unique Values
```bash
curl -s -X GET "${BASE_URL}/cycles/${CYCLE_ID}/sections/unique?column=department&search=Business" \
  -H "Authorization: Bearer ${TOKEN}" | python3 -m json.tool
```

### 1.4 Single Offering with Section Details & Rust Preview
```bash
curl -s -X GET "${BASE_URL}/offerings/${OFFERING_ID}" \
  -H "Authorization: Bearer ${TOKEN}" | python3 -m json.tool
```

### 1.5 Section Audit History
```bash
curl -s -X GET "${BASE_URL}/sections/${SECTION_PK}/history" \
  -H "Authorization: Bearer ${TOKEN}" | python3 -m json.tool
```

---

## 2. Mutation Endpoints

### 2.1 Patch Section (Capacity & Remark)
```bash
curl -s -X PATCH "${BASE_URL}/sections/${SECTION_PK}" \
  -H "Authorization: Bearer ${TOKEN}" \
  -H "Content-Type: application/json" \
  -d '{
    "capacity": 45,
    "remark": "Adjusted capacity for studio cohort",
    "locked": true
  }' | python3 -m json.tool
```

### 2.2 Patch Offering (Credits, Department, Status)
```bash
curl -s -X PATCH "${BASE_URL}/offerings/${OFFERING_ID}" \
  -H "Authorization: Bearer ${TOKEN}" \
  -H "Content-Type: application/json" \
  -d '{
    "credits": 4.0,
    "major_attribute": "Core",
    "minor_attribute": "Core"
  }' | python3 -m json.tool
```

### 2.3 Resplit Offering — Preview
```bash
curl -s -X POST "${BASE_URL}/offerings/${OFFERING_ID}/resplit" \
  -H "Authorization: Bearer ${TOKEN}" \
  -H "Content-Type: application/json" \
  -d '{
    "capacity": 40,
    "min_tail_ratio": 0.75,
    "preview": true
  }' | python3 -m json.tool
```

### 2.4 Resplit Offering — Apply
```bash
curl -s -X POST "${BASE_URL}/offerings/${OFFERING_ID}/resplit" \
  -H "Authorization: Bearer ${TOKEN}" \
  -H "Content-Type: application/json" \
  -d '{
    "capacity": 25,
    "save_as_policy": true,
    "preview": false
  }' | python3 -m json.tool
```

### 2.5 Add Section
```bash
curl -s -X POST "${BASE_URL}/offerings/${OFFERING_ID}/sections" \
  -H "Authorization: Bearer ${TOKEN}" \
  -H "Content-Type: application/json" \
  -d '{
    "capacity": 40
  }' | python3 -m json.tool
```

### 2.6 Merge Sections
```bash
curl -s -X POST "${BASE_URL}/sections/merge" \
  -H "Authorization: Bearer ${TOKEN}" \
  -H "Content-Type: application/json" \
  -d '{
    "section_pks": [5512, 5513],
    "capacity": 80,
    "drop_faculty": false
  }' | python3 -m json.tool
```

### 2.7 Unmerge Section
```bash
curl -s -X POST "${BASE_URL}/sections/${SECTION_PK}/unmerge" \
  -H "Authorization: Bearer ${TOKEN}" | python3 -m json.tool
```

### 2.8 Reletter Offering (Compacts Letters)
```bash
curl -s -X POST "${BASE_URL}/offerings/${OFFERING_ID}/reletter" \
  -H "Authorization: Bearer ${TOKEN}" \
  -H "Content-Type: application/json" \
  -d '{
    "preview": false
  }' | python3 -m json.tool
```

### 2.9 Bulk Update Sections
```bash
curl -s -X POST "${BASE_URL}/sections/bulk-update" \
  -H "Authorization: Bearer ${TOKEN}" \
  -H "Content-Type: application/json" \
  -d '{
    "section_pks": [5512, 5514],
    "patch": {
      "locked": true,
      "capacity": 40
    }
  }' | python3 -m json.tool
```

### 2.10 Soft Cancel Section
```bash
curl -s -X DELETE "${BASE_URL}/sections/${SECTION_PK}" \
  -H "Authorization: Bearer ${TOKEN}" | python3 -m json.tool
```

### 2.11 Hard Delete Section (Admin only, when enrolled=0 and no faculty)
```bash
curl -s -X DELETE "${BASE_URL}/sections/${SECTION_PK}?hard=true" \
  -H "Authorization: Bearer ${TOKEN}" | python3 -m json.tool
```
