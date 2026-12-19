let language = "fa";
let authMode = "login";
let currentUser = null;
const avatarPresetNames = ["shadow","nova","raven","phoenix","zero","crimson"];
let socket = null;
let ownerSetupMode = false;
let inCall = false;
let localStream = null;
let audioEnabled = false;
let videoEnabled = false;
let audioBlockedByHost = false;
let videoBlockedByHost = false;
const peerConnections = new Map();
const remoteTiles = new Map();
const memberMediaStates = new Map();
const iceServers = [
  { urls: "stun:stun.cloudflare.com:3478" },
  { urls: "stun:stun.l.google.com:19302" }
];
const $ = (id) => document.getElementById(id);
