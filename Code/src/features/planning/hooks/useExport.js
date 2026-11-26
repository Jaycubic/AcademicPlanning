// src/hooks/planning/useExport.js
import { useState, useCallback, useRef } from 'react';
import { usePlanningJob } from '../../../hooks/planning/usePlanningJob';
import { reportService } from '../../../services/planning/reportService';
import { downloadBlob } from '../../../utils/planning/downloadBlob';
import { isMockMode } from '../../../services/planning/http';

/**
 * Custom hook to trigger, track, and download planning Excel exports.
 *
 * @param {number} cycleId
 * @returns {{
 *   start: (body?: object) => Promise<void>,
 *   state: 'IDLE'|'RUNNING'|'DONE'|'ERROR',
 *   progress: number|null,
 *   fileId: string|null,
 *   filename: string|null,
 *   fileSize: number|null,
 *   expiresAt: string|null,
 *   download: () => Promise<void>,
 *   error: any,
 *   reset: () => void,
 *   isDownloading: boolean
 * }}
 */
export function useExport(cycleId) {
  const [fileId, setFileId] = useState(null);
  const [filename, setFilename] = useState(null);
  const [fileSize, setFileSize] = useState(null);
  const [expiresAt, setExpiresAt] = useState(null);
  const [isDownloading, setIsDownloading] = useState(false);
  const [downloadError, setDownloadError] = useState(null);

  const mockTimerRef = useRef(null);

  const job = usePlanningJob({
    onDone: (data) => {
      const res = data.result || data.returnvalue || data;
      if (res?.file_id) {
        setFileId(res.file_id);
      }
      if (res?.filename) {
        setFilename(res.filename);
      }
      if (res?.size_bytes) {
        setFileSize(res.size_bytes);
      }
      if (res?.expires_at) {
        setExpiresAt(res.expires_at);
      }
    },
    onError: (err) => {
      console.error('[useExport] Export job failed:', err);
    },
  });

  const start = useCallback(async (body = {}) => {
    setFileId(null);
    setFilename(null);
    setFileSize(null);
    setExpiresAt(null);
    setDownloadError(null);

    if (isMockMode()) {
      job.startJob('mock_job_export_1');
      // Simulate fast progress in mock mode
      let p = 20;
      mockTimerRef.current = setInterval(() => {
        p += 30;
        if (p >= 100) {
          clearInterval(mockTimerRef.current);
          setFileId('mock_file_uuid_123');
          setFilename('Academic_Planning_AY_2027-28.xlsx');
          setFileSize(184320);
          setExpiresAt(new Date(Date.now() + 86400000).toISOString());
        }
      }, 500);
      return;
    }

    try {
      const res = await reportService.startExport(cycleId, body);
      const jobId = res?.data?.jobId || res?.jobId;
      if (jobId) {
        job.startJob(jobId);
      }
    } catch (err) {
      job.reset();
      throw err;
    }
  }, [cycleId, job]);

  const download = useCallback(async () => {
    if (!fileId) return;
    setIsDownloading(true);
    setDownloadError(null);
    try {
      const { blob, filename: resolvedFilename } = await reportService.downloadExport(fileId);
      downloadBlob(blob, resolvedFilename || filename || 'Academic_Planning.xlsx');
    } catch (err) {
      console.error('[useExport] Download failed:', err);
      setDownloadError(err);
      throw err;
    } finally {
      setIsDownloading(false);
    }
  }, [fileId, filename]);

  const reset = useCallback(() => {
    if (mockTimerRef.current) {
      clearInterval(mockTimerRef.current);
    }
    job.reset();
    setFileId(null);
    setFilename(null);
    setFileSize(null);
    setExpiresAt(null);
    setDownloadError(null);
  }, [job]);

  const state = job.status === 'DONE' && fileId
    ? 'DONE'
    : job.isRunning
    ? 'RUNNING'
    : job.status === 'ERROR' || downloadError
    ? 'ERROR'
    : 'IDLE';

  return {
    start,
    state,
    progress: job.progress,
    fileId,
    filename,
    fileSize,
    expiresAt,
    download,
    error: job.error || downloadError,
    reset,
    isDownloading,
  };
}
