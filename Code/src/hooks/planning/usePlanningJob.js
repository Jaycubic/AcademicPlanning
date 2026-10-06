// src/hooks/planning/usePlanningJob.js
import { useState, useRef, useEffect, useCallback } from 'react';
import { jobService } from '../../services/planning/jobService';
import { getSocket } from '../../services/planning/socket';

const POLL_INTERVAL_MS = 3000;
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
    } catch {
      /* socket may not be connected */
    }
  }, []);

  const poll = useCallback(async (id) => {
    try {
      const res = await jobService.get(id);
      const job = res?.data ?? res;
      if (!mountedRef.current) return;

      setProgress(job.progress ?? null);
      setStatus(job.status);

      if (job.status === 'DONE' || job.status === 'COMPLETED') {
        cleanup();
        setStatus('DONE');
        onDone?.(job);
      } else if (job.status === 'ERROR' || job.status === 'FAILED') {
        cleanup();
        setStatus('ERROR');
        const errObj = job.error ?? { message: 'Job failed' };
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

      socket.on('job:progress', (data) => {
        if (data.jobId !== id || !mountedRef.current) return;
        setProgress(data.progress);
        setStatus('RUNNING');
      });
      socket.on('job:done', (data) => {
        if (data.jobId !== id || !mountedRef.current) return;
        setStatus('DONE');
        setProgress(100);
        cleanup();
        onDone?.(data);
      });
      socket.on('job:error', (data) => {
        if (data.jobId !== id || !mountedRef.current) return;
        setStatus('ERROR');
        const errObj = data.error ?? { message: 'Job failed' };
        setError(errObj);
        cleanup();
        onError?.(errObj);
      });
    } catch {
      /* no socket — fall through to polling */
    }

    // Polling fallback (also runs alongside socket; whichever wins is fine)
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
