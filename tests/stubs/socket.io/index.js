export class Server {
  constructor(){ this.sockets=new Map(); this.onConn=null; globalThis.__io=this;
    this.lastSnapshot=null; this.volatile={emit:(ev,d)=>{ if(ev==='snapshot') this.lastSnapshot=d; }}; }   // keep only the latest snapshot (tests read io.lastSnapshot)
  on(ev,fn){ if(ev==='connection') this.onConn=fn; }
  emit(ev,d){ for(const s of this.sockets.values()) s.recv(ev,d); }
  to(id){ return { emit:(ev,d)=>{ const s=this.sockets.get(id); if(s) s.recv(ev,d); } }; }
  connect(id){
    const io=this, handlers={}, log=[];
    const sock={ id, handlers, log,
      on(ev,fn){ handlers[ev]=fn; },
      emit(ev,d){ log.push([ev,d]); },            // server -> this client (via socket.emit)
      recv(ev,d){ log.push([ev,d]); },
      broadcast:{ emit(ev,d){ for(const s of io.sockets.values()) if(s!==sock) s.recv(ev,d); } },
      send(ev,d){ if(handlers[ev]) handlers[ev](d); },
    };
    this.sockets.set(id,sock); this.onConn(sock); return sock;
  }
  disconnect(id){ const s=this.sockets.get(id); s.handlers['disconnect']?.(); this.sockets.delete(id); }
}
