import { io } from "socket.io-client";

const socket = io({
  path: "/socket.io",
  transports: ['websocket']
});

const emitGrabGesture = () => {
  console.log('Emitting grabGesture event with timestamp:', Date.now());
  socket.emit('grabGesture', { timestamp: Date.now() });
};

export { emitGrabGesture };
