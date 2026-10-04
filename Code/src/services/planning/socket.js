// src/services/planning/socket.js
/**
 * Singleton Socket.IO connection for the planning engine.
 * Import getSocket() wherever you need real-time job updates.
 * Only one socket per application lifetime.
 */
import { io } from 'socket.io-client';

let _socket = null;

/**
 * Returns the singleton socket instance, creating it on first call.
 * @returns {import('socket.io-client').Socket}
 */
export function getSocket() {
  if (!_socket) {
    _socket = io({
      path: '/socket.io',
      transports: ['websocket'],
      autoConnect: true,
    });
  }
  return _socket;
}
