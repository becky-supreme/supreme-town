// Only the expected parts of a call set-up message are passed on.
// `gen` is which attempt of the call this message belongs to, so a late
// answer from a peer connection we already replaced cannot land on the new one.

function generation(d) {
  if (!Number.isInteger(d.gen) || d.gen < 0 || d.gen > 1_000_000_000) return null;
  return d.gen;
}

export function cleanSignal(d) {
  if (!d || typeof d !== 'object') return null;
  const gen = generation(d);
  const withGen = (msg) => {
    if (gen != null) msg.gen = gen;
    return msg;
  };
  if (d.bye === true) return withGen({ bye: true });
  if (d.restart === true && !d.sdp && !d.ice) return withGen({ restart: true });
  if (d.sdp && (d.sdp.type === 'offer' || d.sdp.type === 'answer') && typeof d.sdp.sdp === 'string' && d.sdp.sdp.length < 60000) {
    return withGen({ sdp: { type: d.sdp.type, sdp: d.sdp.sdp } });
  }
  if (d.ice && typeof d.ice.candidate === 'string' && d.ice.candidate.length < 2000) {
    return withGen({
      ice: {
        candidate: d.ice.candidate,
        sdpMid: d.ice.sdpMid == null ? null : String(d.ice.sdpMid).slice(0, 40),
        sdpMLineIndex: Number.isInteger(d.ice.sdpMLineIndex) ? d.ice.sdpMLineIndex : null,
        usernameFragment: d.ice.usernameFragment == null ? null : String(d.ice.usernameFragment).slice(0, 80),
      },
    });
  }
  return null;
}
