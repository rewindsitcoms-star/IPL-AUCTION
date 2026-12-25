import { NextRequest } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import OpenAI from "openai";
import { adminDb, jsonError, requireUser } from "@/lib/server";
import { BID_SECONDS, MAX_SQUAD, MAX_OVERSEAS, MIN_SQUAD, PURSE_CRORE, RETENTIONS, TEAMS, validateSquad, Player } from "@/lib/rules";

export const runtime = "nodejs";

async function body(req: NextRequest) { return await req.json(); }
async function membership(roomId: string, uid: string) {
  const snap = await adminDb.doc(`rooms/${roomId}/members/${uid}`).get();
  if (!snap.exists) throw new Error("You are not a member of this invited room.");
  return snap.data()!;
}
async function isAdmin(roomId: string, uid: string) {
  const m = await membership(roomId, uid);
  if (m.role !== "admin") throw new Error("Only the room admin can do that.");
  return m;
}

export async function POST(req: NextRequest, ctx: { params: Promise<{ action: string }> }) {
  try {
    const user = await requireUser(req);
    const { action } = await ctx.params;
    const data = await body(req);

    if (action === "create") {
      const inviteCode = String(data.inviteCode || "").trim().toUpperCase();
      if (inviteCode.length < 6 || inviteCode.length > 12) throw new Error("Invite code must be 6–12 characters.");
      const roomId = crypto.randomUUID().replaceAll("-", "").slice(0, 12).toUpperCase();
      await adminDb.doc(`rooms/${roomId}`).set({
        inviteCode, status: "lobby", createdBy: user.uid, createdAt: FieldValue.serverTimestamp(),
        purseCrore: PURSE_CRORE, currentPlayerId: null, currentBid: null, bidEndsAt: null,
        leaderboardVersion: 0, rulesVersion: 1
      });
      await adminDb.doc(`rooms/${roomId}/members/${user.uid}`).set({
        uid: user.uid, name: (user as any).name || user.email || "Admin", role: "admin", team: null, joinedAt: FieldValue.serverTimestamp()
      });
      return Response.json({ roomId });
    }

    if (action === "join") {
      const roomId = String(data.roomId || "").toUpperCase();
      const inviteCode = String(data.inviteCode || "").trim().toUpperCase();
      const roomRef = adminDb.doc(`rooms/${roomId}`);
      await adminDb.runTransaction(async tx => {
        const room = await tx.get(roomRef);
        if (!room.exists || room.data()!.inviteCode !== inviteCode) throw new Error("Room ID or invite code is incorrect.");
        const memberRef = roomRef.collection("members").doc(user.uid);
        const existing = await tx.get(memberRef);
        if (!existing.exists) tx.set(memberRef, {
          uid: user.uid, name: (user as any).name || user.email || "Participant", role: "owner", team: null, joinedAt: FieldValue.serverTimestamp()
        });
      });
      return Response.json({ ok: true });
    }

    const roomId = String(data.roomId || "").toUpperCase();
    const roomRef = adminDb.doc(`rooms/${roomId}`);
    const member = await membership(roomId, user.uid);

    if (action === "choose-team") {
      const team = String(data.team || "");
      if (!TEAMS.includes(team as any)) throw new Error("Choose a valid IPL franchise.");
      await adminDb.runTransaction(async tx => {
        const room = await tx.get(roomRef);
        if (room.data()?.status !== "lobby") throw new Error("Team selection is closed.");
        const members = await tx.get(roomRef.collection("members"));
        if (members.docs.some(d => d.id !== user.uid && d.data().team === team)) throw new Error("That franchise has already been taken.");
        tx.update(roomRef.collection("members").doc(user.uid), { team });
      });
      return Response.json({ ok: true });
    }

    if (action === "retain") {
      const ids = Array.isArray(data.playerIds) ? data.playerIds.map(String) : [];
      if (ids.length !== RETENTIONS || new Set(ids).size !== RETENTIONS) throw new Error("Select exactly five different retentions.");
      if (!member.team) throw new Error("Choose a franchise first.");
      await adminDb.runTransaction(async tx => {
        const room = await tx.get(roomRef);
        if (room.data()?.status !== "lobby") throw new Error("Retentions are closed.");
        const playerDocs = await Promise.all(ids.map(id => tx.get(adminDb.doc(`players/${id}`))));
        const players = playerDocs.map(d => {
          if (!d.exists) throw new Error("A selected player is missing from the official player database.");
          return { id: d.id, ...d.data() } as Player;
        });
        if (players.some(p => p.team2026 !== member.team)) throw new Error("You may retain only players from your chosen 2026 franchise.");
        if (players.some(p => p.auctionStatus === "auctioned")) throw new Error("Only retained / non-auctioned squad players can be selected as free retentions.");
        const existing = await tx.get(roomRef.collection("retentions").where("team", "==", member.team));
        if (!existing.empty) throw new Error("This franchise has already submitted its five retentions.");
        for (const p of players) tx.set(roomRef.collection("retentions").doc(p.id), {
          playerId: p.id, playerName: p.name, team: member.team, ownerUid: user.uid, costCrore: 0, overseas: !!p.overseas, role: p.role, createdAt: FieldValue.serverTimestamp()
        });
      });
      return Response.json({ ok: true });
    }

    if (action === "start") {
      await isAdmin(roomId, user.uid);
      await adminDb.runTransaction(async tx => {
        const room = await tx.get(roomRef);
        if (room.data()?.status !== "lobby") throw new Error("Auction has already started.");
        const membersSnap = await tx.get(roomRef.collection("members"));
        const owners = membersSnap.docs.filter(d => d.data().role === "owner");
        if (owners.length !== 10) throw new Error("Invite exactly ten participants (one per franchise) before starting.");
        if (owners.some(d => !d.data().team)) throw new Error("Every participant must choose a franchise.");
        if (new Set(owners.map(d => d.data().team)).size !== 10) throw new Error("Each franchise must be selected once.");
        const ret = await tx.get(roomRef.collection("retentions"));
        const byTeam = new Map<string, number>();
        ret.docs.forEach(d => byTeam.set(d.data().team, (byTeam.get(d.data().team) || 0) + 1));
        if (owners.some(d => byTeam.get(d.data().team) !== RETENTIONS)) throw new Error("Every team must submit exactly five retentions.");
        tx.update(roomRef, { status: "auction", startedAt: FieldValue.serverTimestamp() });
      });
      return Response.json({ ok: true });
    }

    if (action === "bid") {
      if (member.role !== "owner" || !member.team) throw new Error("Only a franchise owner can bid.");
      const amount = Number(data.amount);
      if (!Number.isFinite(amount) || amount <= 0) throw new Error("Invalid bid.");
      await adminDb.runTransaction(async tx => {
        const room = await tx.get(roomRef);
        const r = room.data()!;
        if (r.status !== "auction" || !r.currentPlayerId) throw new Error("No player is currently open for bidding.");
        if (r.bidEndsAt && Date.now() > r.bidEndsAt.toMillis()) throw new Error("Bidding time has expired.");
        const playerDoc = await tx.get(adminDb.doc(`players/${r.currentPlayerId}`));
        if (!playerDoc.exists) throw new Error("Player record not found.");
        const player = { id: playerDoc.id, ...playerDoc.data() } as Player;
        const sold = await tx.get(roomRef.collection("sales").where("playerId", "==", player.id));
        if (!sold.empty) throw new Error("This player has already been sold.");
        const squadSnap = await tx.get(roomRef.collection("sales").where("team", "==", member.team));
        const retSnap = await tx.get(roomRef.collection("retentions").where("team", "==", member.team));
        const squad = [...retSnap.docs.map(d => d.data()), ...squadSnap.docs.map(d => d.data())];
        if (squad.length >= MAX_SQUAD) throw new Error("Your squad has reached the 21-player limit.");
        const overseasCount = squad.filter(s => s.overseas === true).length;
        if (player.overseas && overseasCount >= MAX_OVERSEAS) throw new Error("Your team has reached the eight-overseas-player limit.");
        const spent = squadSnap.docs.reduce((sum, d) => sum + Number(d.data().priceCrore || 0), 0);
        const remaining = PURSE_CRORE - spent;
        if (!r.currentBid && (player.basePriceCrore === null || player.basePriceCrore === undefined || Number(player.basePriceCrore) <= 0)) throw new Error("This auctioned player needs a verified base price before bidding.");\n        const minBid = r.currentBid ? Number(r.currentBid.amount) + 0.25 : Number(player.basePriceCrore);
        if (amount < minBid) throw new Error(`Next bid must be at least ₹${minBid.toFixed(2)} crore.`);
        if (amount > remaining) throw new Error("Bid exceeds your remaining purse.");
        tx.update(roomRef, {
          currentBid: { amount, team: member.team, uid: user.uid, name: member.name },
          bidEndsAt: new Date(Date.now() + BID_SECONDS * 1000),
          lastBidAt: FieldValue.serverTimestamp()
        });
      });
      return Response.json({ ok: true });
    }

    if (action === "open-player") {
      await isAdmin(roomId, user.uid);
      const playerId = String(data.playerId || "");
      const p = await adminDb.doc(`players/${playerId}`).get();
      if (!p.exists) throw new Error("Player not found.");
      const room = (await roomRef.get()).data();
      if (room?.status !== "auction") throw new Error("Auction is not live.");
      const sold = await roomRef.collection("sales").where("playerId", "==", playerId).get();
      if (!sold.empty) throw new Error("Player has already been sold.");
      await roomRef.update({
        currentPlayerId: playerId, currentBid: null, bidEndsAt: new Date(Date.now() + BID_SECONDS * 1000)
      });
      return Response.json({ ok: true });
    }

    if (action === "close-player") {
      await isAdmin(roomId, user.uid);
      await adminDb.runTransaction(async tx => {
        const room = await tx.get(roomRef);
        const r = room.data()!;
        if (!r.currentPlayerId) throw new Error("No active player.");
        if (r.bidEndsAt && Date.now() < r.bidEndsAt.toMillis() && !data.force) throw new Error("Thirty-second bidding window is still open.");
        const playerRef = adminDb.doc(`players/${r.currentPlayerId}`);
        const pDoc = await tx.get(playerRef);
        if (!pDoc.exists) throw new Error("Player not found.");
        if (r.currentBid) {
          const p = pDoc.data()!;
          tx.set(roomRef.collection("sales").doc(r.currentPlayerId), {
            playerId: r.currentPlayerId, playerName: p.name, team: r.currentBid.team,
            ownerUid: r.currentBid.uid, priceCrore: r.currentBid.amount, overseas: !!p.overseas,
            role: p.role, soldAt: FieldValue.serverTimestamp()
          });
          tx.update(roomRef, { lastResult: { status: "SOLD", playerName: p.name, team: r.currentBid.team, priceCrore: r.currentBid.amount } });
        } else {
          tx.update(roomRef, { lastResult: { status: "UNSOLD", playerName: pDoc.data()!.name } });
        }
        tx.update(roomRef, { currentPlayerId: null, currentBid: null, bidEndsAt: null, leaderboardVersion: FieldValue.increment(1) });
      });
      return Response.json({ ok: true });
    }

    if (action === "finish") {
      await isAdmin(roomId, user.uid);
      await adminDb.runTransaction(async tx => {
        const room = await tx.get(roomRef);
        if (room.data()?.status !== "auction") throw new Error("Auction is not live.");
        const membersSnap = await tx.get(roomRef.collection("members"));
        const retSnap = await tx.get(roomRef.collection("retentions"));
        const salesSnap = await tx.get(roomRef.collection("sales"));
        const owners = membersSnap.docs.filter(d => d.data().role === "owner");
        for (const owner of owners) {
          const team = owner.data().team;
          const count = retSnap.docs.filter(d => d.data().team === team).length +
            salesSnap.docs.filter(d => d.data().team === team).length;
          if (count < MIN_SQUAD) throw new Error(`${team} has ${count} players; each squad must have at least ${MIN_SQUAD}.`);
        }
        tx.update(roomRef, { status: "finished", finishedAt: FieldValue.serverTimestamp(), currentPlayerId: null, currentBid: null, bidEndsAt: null });
      });
      return Response.json({ ok: true });
    }

    if (action === "auctioneer") {
      await isAdmin(roomId, user.uid);
      const roomSnap = await roomRef.get();
      const r = roomSnap.data()!;
      const playerSnap = r.currentPlayerId ? await adminDb.doc(`players/${r.currentPlayerId}`).get() : null;
      const player = playerSnap?.data();
      if (!process.env.OPENAI_API_KEY) return Response.json({ line: player ? `${player.name} is on the auction block. Bidding is open for 30 seconds!` : "Welcome to the IPL auction room. Admin controls are enabled." });
      const ai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
      const response = await ai.responses.create({
        model: process.env.OPENAI_MODEL || "gpt-4.1-mini",
        input: `You are a concise, energetic IPL fantasy-auction host. This is a virtual-currency game, not gambling. Give one short live auction announcement. Room status: ${r.status}. Player: ${player ? JSON.stringify({name: player.name, role: player.role, basePriceCrore: player.basePriceCrore}) : "none"}. Current bid: ${JSON.stringify(r.currentBid || null)}. Do not invent statistics, bids, or facts.`
      });
      return Response.json({ line: response.output_text });
    }

    if (action === "admin-pause") {
      await isAdmin(roomId, user.uid);
      await roomRef.update({ status: data.paused ? "paused" : "auction" });
      return Response.json({ ok: true });
    }

    throw new Error("Unknown action.");
  } catch (e) {
    return jsonError(e);
  }
}
