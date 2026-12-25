'use client';
import { useEffect, useMemo, useState } from "react";
import { createUserWithEmailAndPassword, signInWithEmailAndPassword, signInWithPopup, signOut, onAuthStateChanged, User } from "firebase/auth";
import { collection, doc, onSnapshot, orderBy, query } from "firebase/firestore";
import { auth, db, googleProvider } from "@/lib/firebase-client";
import { TEAMS, Player, RETENTIONS } from "@/lib/rules";
import "./style.css";

type Room = { status: string; currentPlayerId: string|null; currentBid: any; bidEndsAt: any; lastResult: any };
export default function Home() {
  const [user,setUser] = useState<User|null>(null);
  const [email,setEmail] = useState(""); const [password,setPassword] = useState("");
  const [roomId,setRoomId] = useState(""); const [invite,setInvite] = useState("");
  const [room,setRoom] = useState<Room|null>(null); const [members,setMembers] = useState<any[]>([]);
  const [players,setPlayers] = useState<Player[]>([]); const [retained,setRetained] = useState<string[]>([]);
  const [playerId,setPlayerId] = useState(""); const [message,setMessage] = useState("");
  const [myMember,setMyMember] = useState<any>(null); const [sales,setSales] = useState<any[]>([]);
  const [retentions,setRetentions] = useState<any[]>([]); const [clock,setClock] = useState(Date.now());
  const [aiLine,setAiLine] = useState("");
  useEffect(()=>onAuthStateChanged(auth,setUser),[]);
  useEffect(()=>{const t=setInterval(()=>setClock(Date.now()),250);return()=>clearInterval(t)},[]);
  useEffect(()=>{
    if(!roomId || !user) return;
    const unsub1=onSnapshot(doc(db,"rooms",roomId),s=>setRoom(s.exists()?s.data() as Room:null));
    const unsub2=onSnapshot(collection(db,"rooms",roomId,"members"),s=>{const a=s.docs.map(d=>({uid:d.id,...d.data()}));setMembers(a);setMyMember(a.find(x=>x.uid===user.uid)||null)});
    const unsub3=onSnapshot(collection(db,"rooms",roomId,"sales"),s=>setSales(s.docs.map(d=>d.data())));
    const unsub4=onSnapshot(collection(db,"rooms",roomId,"retentions"),s=>setRetentions(s.docs.map(d=>d.data())));
    const unsub5=onSnapshot(collection(db,"players"),s=>setPlayers(s.docs.map(d=>({id:d.id,...d.data()} as Player))));
    return()=>{unsub1();unsub2();unsub3();unsub4();unsub5()};
  },[roomId,user]);
  async function action(name:string, payload:any={}) {
    if(!user) throw new Error("Sign in first.");
    const token=await user.getIdToken();
    const res=await fetch(`/api/${name}`,{method:"POST",headers:{"Content-Type":"application/json","Authorization":`Bearer ${token}`},body:JSON.stringify({...payload,roomId})});
    const data=await res.json(); if(!res.ok) throw new Error(data.error||"Request failed"); return data;
  }
  async function run(fn:()=>Promise<any>){try{setMessage("");await fn()}catch(e:any){setMessage(e.message||"Something went wrong.")}}
  const currentPlayer=players.find(p=>p.id===room?.currentPlayerId);
  const mineSpent=sales.filter(s=>s.team===myMember?.team).reduce((a,s)=>a+Number(s.priceCrore),0);
  const mineRet=retentions.filter(s=>s.team===myMember?.team);
  const mineSquad=[...mineRet,...sales.filter(s=>s.team===myMember?.team)];
  const remaining=80-mineSpent;
  const remainingSecs=room?.bidEndsAt?Math.max(0,Math.ceil((room.bidEndsAt.toMillis()-clock)/1000)):0;
  const sortedSales=[...sales].sort((a,b)=>b.priceCrore-a.priceCrore);
  const isAdmin=myMember?.role==="admin";
  if(!user) return <main className="auth"><section className="panel"><div className="eyebrow">IPL 2026 • PRIVATE AUCTION</div><h1>Build your<br/><em>champion squad.</em></h1><p>Sign in to join an invite-only room. Each franchise has one owner.</p><input placeholder="Email" value={email} onChange={e=>setEmail(e.target.value)}/><input placeholder="Password" type="password" value={password} onChange={e=>setPassword(e.target.value)}/><button onClick={()=>run(()=>signInWithEmailAndPassword(auth,email,password))}>Sign in</button><button className="secondary" onClick={()=>run(()=>createUserWithEmailAndPassword(auth,email,password))}>Create account</button><button className="google" onClick={()=>run(()=>signInWithPopup(auth,googleProvider))}>Continue with Google</button>{message&&<p className="error">{message}</p>}</section></main>;
  return <main>
    <header><div><div className="eyebrow">THE 2026 FRANCHISE AUCTION</div><h1>IPL <em>Auction Room</em></h1></div><div className="userbox">{user.email}<button className="tiny secondary" onClick={()=>signOut(auth)}>Sign out</button></div></header>
    {!roomId ? <section className="panel roomsetup"><h2>Enter the room</h2><p>Create a private room or join with the room ID and invite code.</p><input placeholder="Room ID (for joining)" value={roomId} onChange={e=>setRoomId(e.target.value)}/><input placeholder="Invite code" value={invite} onChange={e=>setInvite(e.target.value)}/><button onClick={()=>run(async()=>{await action("join",{roomId,inviteCode:invite});setMessage("Joined room.")})}>Join room</button><div className="or">OR CREATE A NEW ROOM</div><input placeholder="Create an invite code (6–12 characters)" value={invite} onChange={e=>setInvite(e.target.value)}/><button onClick={()=>run(async()=>{const t=await user.getIdToken();const r=await fetch("/api/create",{method:"POST",headers:{"Content-Type":"application/json","Authorization":`Bearer ${t}`},body:JSON.stringify({inviteCode:invite})});const d=await r.json();if(!r.ok)throw Error(d.error);setRoomId(d.roomId);setMessage(`Room created: ${d.roomId}`)})}>Create room</button>{message&&<p className="notice">{message}</p>}</section> :
    <>
    <section className="roombar"><div><span className="pill">{room?.status||"connecting"}</span><strong>Room {roomId}</strong><button className="tiny secondary" onClick={()=>navigator.clipboard.writeText(roomId)}>Copy ID</button></div><span>{members.length}/11 connected including admin</span></section>
    {room?.status==="lobby" && <section className="panel"><h2>Choose your franchise</h2><div className="teamgrid">{TEAMS.map(t=><button key={t} className={myMember?.team===t?"team selected":"team"} disabled={members.some(m=>m.team===t&&m.uid!==user.uid)} onClick={()=>run(()=>action("choose-team",{team:t}))}>{t}{members.some(m=>m.team===t&&m.uid!==user.uid)?" • Taken":""}</button>)}</div><h3>Free retentions — select exactly five</h3><p>Only players from your selected 2026 franchise who were retained / not auctioned are eligible. Retentions cost ₹0 and do not reduce your purse.</p><div className="playergrid">{players.filter(p=>p.team2026===myMember?.team&&p.auctionStatus==="retained").map(p=><label className="player" key={p.id}><input type="checkbox" checked={retained.includes(p.id)||mineRet.some(x=>x.playerId===p.id)} disabled={mineRet.length>0||(!retained.includes(p.id)&&retained.length>=5)} onChange={e=>setRetained(old=>e.target.checked?[...old,p.id]:old.filter(x=>x!==p.id))}/><b>{p.name}</b><small>{p.role} • {p.overseas?"Overseas":"Indian"}</small></label>)}</div><button disabled={retained.length!==5||mineRet.length>0} onClick={()=>run(()=>action("retain",{playerIds:retained}))}>{mineRet.length? "Retentions submitted":`Submit ${retained.length}/5 retentions`}</button>{isAdmin&&<button className="secondary" onClick={()=>run(()=>action("start"))}>Start auction (all 10 owners + 5 retentions each)</button>}</section>}
    {room?.status==="auction"||room?.status==="paused" ? <div className="dashboard">
      <section className="panel live"><div className="eyebrow">LIVE AUCTION</div>{currentPlayer?<><div className="playerhero"><div className="avatar">{currentPlayer.name.split(" ").map(x=>x[0]).slice(0,2).join("")}</div><div><h2>{currentPlayer.name}</h2><p>{currentPlayer.role} • {currentPlayer.overseas?"Overseas":"Indian"} • {currentPlayer.battingStyle||"Batting style n/a"} • {currentPlayer.bowlingStyle||"Bowling style n/a"}</p><div className="price">Base ₹{currentPlayer.basePriceCrore??"—"} Cr</div></div></div><div className="bidbox"><div><small>CURRENT BID</small><h2>{room.currentBid?`₹${Number(room.currentBid.amount).toFixed(2)} Cr`:"No bids yet"}</h2><p>{room.currentBid?`Leading: ${room.currentBid.team}`:"Be the first to bid"}</p></div><div className="timer">{remainingSecs}s</div></div>{currentPlayer.careerStats&&<p className="stats">IPL career: {JSON.stringify(currentPlayer.careerStats)}</p>}{currentPlayer.season2026Stats&&<p className="stats">2026 season: {JSON.stringify(currentPlayer.season2026Stats)}</p>}<div className="bidcontrols"><button disabled={myMember?.role!=="owner"||remainingSecs===0||remaining<0||currentPlayer.basePriceCrore===null||currentPlayer.basePriceCrore===undefined} onClick={()=>run(()=>action("bid",{amount:room.currentBid?Number(room.currentBid.amount)+0.25:Number(currentPlayer.basePriceCrore)}))}>Bid next increment</button>{isAdmin&&<><button className="secondary" onClick={()=>run(async()=>{await action("close-player");})}>Close / settle</button><button className="secondary" onClick={()=>run(async()=>{const d=await action("auctioneer");setAiLine(d.line)})}>AI auctioneer line</button></>}</div></>:<><h2>Waiting for next player</h2><p>The admin will open the next player from the auction queue.</p></>}{aiLine&&<blockquote>{aiLine}</blockquote>}{room?.lastResult&&<p className="notice">{room.lastResult.status}: {room.lastResult.playerName} {room.lastResult.team?`— ${room.lastResult.team} for ₹${room.lastResult.priceCrore} Cr`:""}</p>}</section>
      <aside className="panel purse"><div className="eyebrow">YOUR FRANCHISE</div><h2>{myMember?.team||"Choose a team"}</h2><div className="purseamount">₹{remaining.toFixed(2)} <small>Cr left</small></div><p>₹80 Cr starting purse • retentions are free</p><div className="meter"><span style={{width:`${Math.max(0,Math.min(100,(mineSpent/80)*100))}%`}}/></div><p>{mineSquad.length}/21 squad players • {mineRet.length}/5 retentions</p><p>{mineSquad.filter(p=>p.overseas).length}/8 overseas</p><hr/><h3>Squad</h3>{mineSquad.map((p:any)=><div className="squadrow" key={p.playerId}>{p.playerName||players.find(x=>x.id===p.playerId)?.name}<small>{p.costCrore===0?"RETained":`₹${p.priceCrore} Cr`}</small></div>)}</aside>
      <section className="panel leaderboard"><h2>Live leaderboard</h2>{TEAMS.map(t=>{const teamSales=sales.filter(s=>s.team===t);const ret=retentions.filter(s=>s.team===t);const spent=teamSales.reduce((a,s)=>a+Number(s.priceCrore),0);return <div className="leaderrow" key={t}><b>{t}</b><span>{ret.length+teamSales.length}/21 players</span><strong>₹{(80-spent).toFixed(2)} Cr</strong></div>})}</section>
      {isAdmin&&<section className="panel admin"><h2>Admin controls</h2><p>Player records must be imported by the room admin through the Firebase players collection before the auction. Use the provided CSV template in the project.</p><input placeholder="Player document ID to open" value={playerId} onChange={e=>setPlayerId(e.target.value)}/><button onClick={()=>run(()=>action("open-player",{playerId}))}>Open player for 30 seconds</button><button className="secondary" onClick={()=>run(()=>action("admin-pause",{paused:room?.status!=="paused"}))}>{room?.status==="paused"?"Resume":"Pause"} auction</button><button className="secondary" onClick={()=>run(()=>action("finish"))}>Finish auction (requires 15 players per team)</button></section>}
    </div>:null}
    <section className="panel"><h2>Participants</h2>{members.map(m=><div className="leaderrow" key={m.uid}><b>{m.name}</b><span>{m.team||"Selecting franchise"}</span><small>{m.role}</small></div>)}</section>
    {message&&<p className="error">{message}</p>}
    </>
    }
    <footer>Virtual-currency game • No real-money transactions • Admin actions are server-validated</footer>
  </main>;
}
