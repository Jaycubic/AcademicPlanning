import { io } from "socket.io-client";

const socket = io('http://flameprogramoffice.in', {
  path: "/api/socket.io",
  transports: ['websocket']
});

const emitGrabGesture = () => {
  console.log('Emitting grabGesture event with timestamp:', Date.now());
  socket.emit('grabGesture', { timestamp: Date.now() });
};

export { emitGrabGesture };
