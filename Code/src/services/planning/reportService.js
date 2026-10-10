// src/services/planning/reportService.js
import axios from 'axios';
import { api, isMockMode } from './http';

// Mock fixtures
import summarySchoolFixture from './__fixtures__/summary_school.json';
import summaryDeptFixture from './__fixtures__/summary_department.json';
import uniqueSummaryFixture from './__fixtures__/unique_summary.json';
import uniqueDetailFixture from './__fixtures__/unique_detail.json';
import sufficiencyFixture from './__fixtures__/sufficiency.json';
import facultyLoadFixture from './__fixtures__/faculty_load.json';
import facultyListFixture from './__fixtures__/faculty_list.json';
import parityGoldenFixture from './__fixtures__/parity_golden.json';
import parityDiffFixture from './__fixtures__/parity_diff.json';
import timetableFeedFixture from './__fixtures__/timetable_feed.json';
import auditFixture from './__fixtures__/audit.json';

function parseFilename(disposition, fallback = 'download.xlsx') {
  if (!disposition) return fallback;
  const match = disposition.match(/filename[^;=\n]*=((['"]).*?\2|[^;\n]*)/);
  if (match && match[1]) {
    return match[1].replace(/['"]/g, '').trim();
  }
  return fallback;
}

export const reportService = {
  /**
   * GET /cycles/:id/summary/school
   */
  async summarySchool(cycleId) {
    if (isMockMode()) return summarySchoolFixture;
    return api('GET', `/cycles/${cycleId}/summary/school`);
  },

  /**
   * GET /cycles/:id/summary/department
   */
  async summaryDepartment(cycleId) {
    if (isMockMode()) return summaryDeptFixture;
    return api('GET', `/cycles/${cycleId}/summary/department`);
  },

  /**
   * GET /cycles/:id/summary/unique-courses
   */
  async uniqueCourses(cycleId, { detail = false, page = 1, limit = 50, q = '' } = {}) {
    if (isMockMode()) {
      return detail ? uniqueDetailFixture : uniqueSummaryFixture;
    }
    return api('GET', `/cycles/${cycleId}/summary/unique-courses`, {
      params: { detail, page, limit, q },
    });
  },

  /**
   * GET /cycles/:id/summary/faculty-sufficiency
   */
  async sufficiency(cycleId, { include_empty = false } = {}) {
    if (isMockMode()) return sufficiencyFixture;
    return api('GET', `/cycles/${cycleId}/summary/faculty-sufficiency`, {
      params: { include_empty },
    });
  },

  /**
   * GET /cycles/:id/summary/faculty-list
   */
  async facultyList(cycleId, params = {}) {
    if (isMockMode()) return facultyListFixture;
    return api('GET', `/cycles/${cycleId}/summary/faculty-list`, { params });
  },

  /**
   * GET /cycles/:id/summary/faculty-load
   */
  async facultyLoad(cycleId, params = {}) {
    if (isMockMode()) return facultyLoadFixture;
    return api('GET', `/cycles/${cycleId}/summary/faculty-load`, { params });
  },

  /**
   * POST /cycles/:id/export
   */
  async startExport(cycleId, body = {}) {
    if (isMockMode()) {
      return { data: { jobId: 'mock_job_export_1' } };
    }
    return api('POST', `/cycles/${cycleId}/export`, { data: body });
  },

  /**
   * GET /exports/:fileId (Download binary workbook)
   */
  async downloadExport(fileId) {
    if (isMockMode()) {
      const mockBlob = new Blob(['Mock Excel File Content'], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      });
      return { blob: mockBlob, filename: 'Academic_Planning_Mock.xlsx' };
    }

    const deviceId = localStorage.getItem('deviceId') || '';
    const res = await axios.get(`/api/planning/exports/${fileId}`, {
      responseType: 'blob',
      withCredentials: true,
      headers: {
        'x-device-id': deviceId,
      },
    });

    const filename = parseFilename(
      res.headers['content-disposition'],
      'Academic_Planning.xlsx'
    );

    return { blob: res.data, filename };
  },

  /**
   * GET /cycles/:id/export (Direct binary workbook download)
   */
  async downloadDirect(cycleId, params = {}) {
    if (isMockMode()) {
      const mockBlob = new Blob(['Mock Excel File Content'], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      });
      return { blob: mockBlob, filename: `Academic_Planning_Cycle_${cycleId}.xlsx` };
    }

    const deviceId = localStorage.getItem('deviceId') || '';
    const res = await axios.get(`/api/planning/cycles/${cycleId}/export`, {
      params,
      responseType: 'blob',
      withCredentials: true,
      headers: {
        'x-device-id': deviceId,
      },
    });

    const filename = parseFilename(
      res.headers['content-disposition'],
      `Academic_Planning_Cycle_${cycleId}.xlsx`
    );

    return { blob: res.data, filename };
  },

  /**
   * GET /cycles/:id/parity
   */
  async parity(cycleId, params = {}) {
    if (isMockMode()) {
      return params?.against ? { data: parityDiffFixture } : { data: parityGoldenFixture };
    }
    return api('GET', `/cycles/${cycleId}/parity`, { params });
  },

  /**
   * GET /cycles/:id/golden-parity
   */
  async goldenParity(cycleId) {
    return api('GET', `/cycles/${cycleId}/golden-parity`);
  },

  /**
   * GET /cycles/:id/timetable-readiness
   */
  async timetableReadiness(cycleId) {
    return api('GET', `/cycles/${cycleId}/timetable-readiness`);
  },

  /**
   * GET /cycles/:id/timetable-feed (JSON)
   */
  async timetableFeed(cycleId, params = {}) {
    if (isMockMode()) return timetableFeedFixture;
    return api('GET', `/cycles/${cycleId}/timetable-feed`, {
      params: { ...params, format: 'json' },
    });
  },

  /**
   * GET /cycles/:id/timetable-feed?format=csv (Blob)
   */
  async timetableFeedCsv(cycleId, params = {}) {
    if (isMockMode()) {
      const mockCsv = new Blob(['Section PK,Section ID,Batch\n101,CS101-A,UG2027'], {
        type: 'text/csv',
      });
      return { blob: mockCsv, filename: `timetable_feed_cycle_${cycleId}.csv` };
    }

    const deviceId = localStorage.getItem('deviceId') || '';
    const res = await axios.get(`/api/planning/cycles/${cycleId}/timetable-feed`, {
      params: { ...params, format: 'csv' },
      responseType: 'blob',
      withCredentials: true,
      headers: {
        'x-device-id': deviceId,
      },
    });

    const filename = parseFilename(
      res.headers['content-disposition'],
      `timetable_feed_cycle_${cycleId}.csv`
    );

    return { blob: res.data, filename };
  },

  /**
   * GET /cycles/:id/audit
   */
  async audit(cycleId, params = {}) {
    if (isMockMode()) return auditFixture;
    return api('GET', `/cycles/${cycleId}/audit`, { params });
  },

  /**
   * GET /cycles/:id/audit/:logId
   */
  async auditDetail(cycleId, logId) {
    if (isMockMode()) {
      return {
        data: {
          id: logId,
          cycle_id: cycleId,
          entity: 'SECTION',
          entity_id: '1001',
          action: 'UPDATE',
          before: { capacity: 40, section_id: 'CS101-A' },
          after: { capacity: 45, section_id: 'CS101-A' },
          username: 'admin',
          created_at: new Date().toISOString(),
        },
      };
    }
    return api('GET', `/cycles/${cycleId}/audit/${logId}`);
  },
};
