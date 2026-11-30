const $ = (id) => document.getElementById(id);
let socket = null;

function log(msg) {
  const line = document.createElement('div');
  line.textContent = new Date().toLocaleTimeString() + '  ' + msg;
  $('log').appendChild(line);
  $('log').scrollTop = $('log').scrollHeight;
}
function setConnected(on) {
  $('status').textContent = on ? 'Connected' : 'Disconnected';
  $('join').disabled = $('leave').disabled = $('disconnect').disabled = !on;
  $('connect').disabled = on;
}
function showSeats({ tierId, availableSeats }) {
  let card = document.getElementById('tier-' + tierId);
  if (!card) {
    card = document.createElement('div');
    card.className = 'tier';
    card.id = 'tier-' + tierId;
    card.innerHTML = '<small></small><b></b>seats left';
    card.querySelector('small').textContent = 'Tier ' + tierId.slice(0, 8);
    $('tiers').appendChild(card);
  }
  card.querySelector('b').textContent = availableSeats;
  card.classList.add('flash');
  setTimeout(() => card.classList.remove('flash'), 600);
}

$('connect').onclick = () => {
  socket = io('/notifications', { auth: { token: $('token').value.trim() }, reconnection: false });
  socket.on('connect', () => { setConnected(true); log('connected, id ' + socket.id); });
  socket.on('disconnect', (reason) => { setConnected(false); log('disconnected: ' + reason); });
  socket.on('connect_error', (err) => log('connect error: ' + err.message));
  socket.on('auth_error', (e) => log('auth error: ' + e.message));
  socket.on('exception', (e) => log('server exception: ' + JSON.stringify(e)));
  socket.on('joined', (e) => log('joined event ' + e.eventId));
  socket.on('left', (e) => log('left event ' + e.eventId));
  socket.on('seats_updated', (e) => { log('seats_updated ' + JSON.stringify(e)); showSeats(e); });
  socket.on('booking_confirmed', (e) => log('booking_confirmed ' + JSON.stringify(e)));
  socket.on('organizer_alert', (e) => log('organizer_alert ' + JSON.stringify(e)));
};
$('join').onclick = () => socket.emit('join_event', { eventId: $('eventId').value.trim() });
$('leave').onclick = () => socket.emit('leave_event', { eventId: $('eventId').value.trim() });
$('disconnect').onclick = () => socket.disconnect();