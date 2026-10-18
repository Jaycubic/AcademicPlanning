// src/hooks/planning/usePlanningJob.js
import { useState, useRef, useEffect, useCallback } from 'react';
import { jobService } from '../../services/planning/jobService';
import { getSocket } from '../../services/planning/socket';

const POLL_INTERVAL_MS = 2000;
const TIMEOUT_MS = 10 * 60 * 1000; // 10 minutes

/**
 * Manages a background planning job (socket + polling fallback).
 * 
 * @param {{ onDone?: (result) => void, onError?: (err) => void }} callbacks
 * @returns {{ startJob, jobId, progress, status, isRunning, error, reset }}
 */
export function usePlanningJob({ onDone, onError } = {}) {
  const [jobId, setJobId] = useState(null);
  const [progress, setProgress] = useState(null);
  const [status, setStatus] = useState(null); // 'PENDING'|'RUNNING'|'DONE'|'ERROR'|'TIMEOUT'
  const [error, setError] = useState(null);

  const pollRef = useRef(null);
  const timeoutRef = useRef(null);
  const mountedRef = useRef(true);

  const isRunning = !!(jobId && (status === 'PENDING' || status === 'RUNNING'));

  const cleanup = useCallback(() => {
    if (pollRef.current) {
      clearInterval(pollRef.current);
      pollRef.current = null;
    }
    if (timeoutRef.current) {
      clearTimeout(timeoutRef.current);
      timeoutRef.current = null;
    }
    try {
      const socket = getSocket();
      socket.off('job:progress');
      socket.off('job:done');
      socket.off('job:error');
      socket.off('planning:job');
      socket.off('allocationProgress');
      socket.off('jobProgress');
    } catch {
      /* socket may not be connected */
    }
  }, []);

  const poll = useCallback(async (id) => {
    try {
      const res = await jobService.get(id);
      const job = res?.data ?? res;
      if (!mountedRef.current) return;

      const rawStatus = String(job.status || job.state || '').toUpperCase();
      const rawProgress = job.progress != null ? Math.min(Math.max(Math.round(job.progress), 0), 100) : null;
      setProgress(rawProgress);
      setStatus(rawStatus === 'ACTIVE' ? 'RUNNING' : (rawStatus === 'COMPLETED' || rawStatus === 'SUCCEEDED' ? 'DONE' : rawStatus));

      if (rawStatus === 'DONE' || rawStatus === 'COMPLETED' || rawStatus === 'SUCCEEDED') {
        cleanup();
        setStatus('DONE');
        setProgress(100);
        onDone?.(job);
      } else if (rawStatus === 'ERROR' || rawStatus === 'FAILED') {
        cleanup();
        setStatus('ERROR');
        const errObj = job.error ?? { message: job.failedReason || 'Job failed' };
        setError(errObj);
        onError?.(errObj);
      }
    } catch (err) {
      if (!mountedRef.current) return;
      setError(err);
      cleanup();
      onError?.(err);
    }
  }, [cleanup, onDone, onError]);

  const startJob = useCallback((id) => {
    cleanup();
    setJobId(id);
    setProgress(null);
    setStatus('PENDING');
    setError(null);

    // Timeout after 10 minutes
    timeoutRef.current = setTimeout(() => {
      if (!mountedRef.current) return;
      setStatus('TIMEOUT');
      const timeoutErr = {
        code: 'TIMEOUT',
        message: 'Still running or stuck — check the server log',
      };
      setError(timeoutErr);
      cleanup();
      onError?.(timeoutErr);
    }, TIMEOUT_MS);

    // Try socket first
    try {
      const socket = getSocket();
      socket.emit('subscribe:job', id);

      const handleProgress = (data) => {
        if (!data || (data.jobId && String(data.jobId) !== String(id)) || !mountedRef.current) return;
        const clamped = data.progress != null ? Math.min(Math.max(Math.round(data.progress), 0), 100) : null;
        setProgress(clamped);
        setStatus('RUNNING');
      };

      const handleDone = (data) => {
        if (!data || (data.jobId && String(data.jobId) !== String(id)) || !mountedRef.current) return;
        setStatus('DONE');
        setProgress(100);
        cleanup();
        onDone?.(data);
      };

      const handleError = (data) => {
        if (!data || (data.jobId && String(data.jobId) !== String(id)) || !mountedRef.current) return;
        setStatus('ERROR');
        const errObj = data.error ?? { message: 'Job failed' };
        setError(errObj);
        cleanup();
        onError?.(errObj);
      };

      socket.on('job:progress', handleProgress);
      socket.on('job:done', handleDone);
      socket.on('job:error', handleError);
      socket.on('allocationProgress', (data) => {
        if (!data || (data.jobId && String(data.jobId) !== String(id))) return;
        if (data.status === 'SUCCEEDED' || data.status === 'DONE' || data.state === 'completed') {
          handleDone(data);
        } else if (data.status === 'FAILED' || data.status === 'ERROR' || data.state === 'failed') {
          handleError(data);
        } else {
          handleProgress(data);
        }
      });
      socket.on('planning:job', (data) => {
        if (!data || String(data.jobId) !== String(id) || !mountedRef.current) return;
        if (data.state === 'completed' || data.status === 'SUCCEEDED') {
          handleDone(data);
        } else if (data.state === 'failed' || data.status === 'FAILED') {
          handleError(data);
        } else {
          handleProgress(data);
        }
      });
    } catch {
      /* no socket — fall through to polling */
    }

    // Polling fallback (runs alongside socket; whichever wins is fine)
    pollRef.current = setInterval(() => poll(id), POLL_INTERVAL_MS);
    // Immediate first poll
    poll(id);
  }, [cleanup, poll, onDone, onError]);

  const reset = useCallback(() => {
    cleanup();
    setJobId(null);
    setProgress(null);
    setStatus(null);
    setError(null);
  }, [cleanup]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      cleanup();
    };
  }, [cleanup]);

  return { startJob, jobId, progress, status, isRunning, error, reset };
}
