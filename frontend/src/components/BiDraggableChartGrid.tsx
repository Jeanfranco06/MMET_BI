'use client';

import { useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import { GripVertical, MoveDiagonal2, RotateCcw } from 'lucide-react';
import styles from './BiVisualWorkspace.module.css';

export interface ChartSize { columns:number; height:number }
interface Item { id:string; title:string; node:ReactNode }
interface Props { editable?:boolean; items:Item[]; sizes:Record<string,ChartSize>; onMove:(id:string,index:number)=>void; onSize:(id:string,size:ChartSize|null)=>void }
type Session = {
  id:string; mode:'move'|'resize'; pointer:number; handle:HTMLButtonElement; tile:HTMLElement;
  startX:number; startY:number; x:number; y:number; startScroll:number; scroller:HTMLElement;
  rect:DOMRect; gridRect:DOMRect; scrollRect:{top:number;bottom:number};
  siblings:Array<{id:string;node:HTMLElement;rect:DOMRect}>;
  original:ChartSize; size:ChartSize; destination:string|null; moved:boolean; lastFrame:number;
};
const clamp=(value:number,min:number,max:number)=>Math.min(max,Math.max(min,value));
const defaults=(id:string):ChartSize=>({columns:id==='intervenciones-ranking'?12:6,height:350});
function scrollParent(element:HTMLElement):HTMLElement {
  let parent=element.parentElement;
  while(parent){if(/auto|scroll/.test(getComputedStyle(parent).overflowY)&&parent.scrollHeight>parent.clientHeight)return parent;parent=parent.parentElement;}
  return document.scrollingElement as HTMLElement || document.documentElement;
}

export function BiDraggableChartGrid({items,sizes,onMove,onSize,editable=false}:Props){
  const grid=useRef<HTMLElement|null>(null);
  const session=useRef<Session|null>(null), frame=useRef(0);
  const lastRects=useRef(new Map<string,DOMRect>());
  const restoreFocus=useRef<HTMLButtonElement|null>(null);
  const [status,setStatus]=useState('');
  const hint=useId();
  const current=useRef({items,sizes,onMove,onSize});current.current={items,sizes,onMove,onSize};

  // Stable item keys retain the canvas and interpretation state after a drop.
  useLayoutEffect(()=>{
    const next=new Map<string,DOMRect>();
    const nodes=grid.current?.querySelectorAll<HTMLElement>('[data-chart-tile]');
    nodes?.forEach(node=>next.set(node.dataset.chartTile!,node.getBoundingClientRect()));
    if(!matchMedia('(prefers-reduced-motion: reduce)').matches){
      nodes?.forEach(node=>{
        const before=lastRects.current.get(node.dataset.chartTile!),after=next.get(node.dataset.chartTile!);
        if(!before||!after)return;
        const dx=before.left-after.left,dy=before.top-after.top;
        if(Math.abs(dx)+Math.abs(dy)>1)node.animate([{translate:`${dx}px ${dy}px`},{translate:'0 0'}],{duration:160,easing:'ease-out'});
      });
    }
    lastRects.current=next;
    const handle=restoreFocus.current;
    if(handle?.isConnected){handle.focus({preventScroll:true});restoreFocus.current=null;}
  },[items.map(item=>item.id).join('|')]);

  const paint=()=>{
    const active=session.current;if(!active)return;
    if(active.mode==='move'){
      const now=performance.now(),dt=Math.min(32,now-active.lastFrame);active.lastFrame=now;
      const zone=64;
      const speed=active.y<active.scrollRect.top+zone?-clamp((active.scrollRect.top+zone-active.y)/zone,0,1):active.y>active.scrollRect.bottom-zone?clamp((active.y-active.scrollRect.bottom+zone)/zone,0,1):0;
      if(active.moved&&speed)active.scroller.scrollTop+=speed*dt*.65;
      const scroll=active.scroller.scrollTop-active.startScroll;
      active.tile.style.transform=`translate3d(${active.x-active.startX}px,${active.y-active.startY+scroll}px,0)`;
      const contentY=active.y+scroll;
      let target:string|null=null;
      if(active.x>=active.gridRect.left-40&&active.x<=active.gridRect.right+40){
        let distance=Infinity;
        for(const sibling of active.siblings){
          const dx=active.x-clamp(active.x,sibling.rect.left,sibling.rect.right);
          const dy=contentY-clamp(contentY,sibling.rect.top,sibling.rect.bottom);
          const score=dx*dx+dy*dy;
          if(score<distance){distance=score;target=sibling.id;}
        }
      }
      active.destination=target===active.id?null:target;
      for(const sibling of active.siblings)sibling.node.toggleAttribute('data-drop-target',sibling.id===active.destination);
    }else{
      const dx=active.x-active.startX,dy=active.y-active.startY;
      const column=(active.gridRect.width+20)/12;
      const columns=Math.abs(dx)>10?clamp(Math.round((active.rect.width+dx+20)/column),6,12):active.original.columns;
      active.size={columns,height:clamp(Math.round((active.original.height+dy)/10)*10,240,800)};
      active.tile.style.setProperty('--bi-columns',String(active.size.columns));
      active.tile.style.setProperty('--bi-plot-height',active.size.height+'px');
    }
  };
  const tick=()=>{frame.current=0;paint();if(session.current?.mode==='move')frame.current=requestAnimationFrame(tick);};
  const finish=(cancel=false)=>{
    const active=session.current;if(!active)return;
    if(frame.current)cancelAnimationFrame(frame.current);frame.current=0;
    if(!cancel)paint();
    session.current=null;
    active.tile.style.removeProperty('transform');
    active.tile.removeAttribute('data-manipulating');
    grid.current?.removeAttribute('data-manipulating');
    for(const sibling of active.siblings)sibling.node.removeAttribute('data-drop-target');
    active.tile.style.setProperty('--bi-columns',String(active.original.columns));
    active.tile.style.setProperty('--bi-plot-height',active.original.height+'px');
    if(active.handle.hasPointerCapture(active.pointer))active.handle.releasePointerCapture(active.pointer);
    const title=current.current.items.find(item=>item.id===active.id)?.title||'Gráfica';
    if(cancel){setStatus('Cambio cancelado.');return;}
    if(!active.moved)return;
    if(active.mode==='resize'){
      current.current.onSize(active.id,active.size);
      setStatus(`Tamaño de «${title}» actualizado.`);
    }else if(active.destination){
      lastRects.current=new Map(active.siblings.map(sibling=>[sibling.id,sibling.node.getBoundingClientRect()]));
      // Include the dragged card's release position in the drop animation.
      lastRects.current.set(active.id,new DOMRect(active.rect.x+active.x-active.startX,active.rect.y+active.y-active.startY,active.rect.width,active.rect.height));
      const index=current.current.items.findIndex(item=>item.id===active.destination);
      restoreFocus.current=active.handle;
      current.current.onMove(active.id,index);
      setStatus(`«${title}» movida a la posición ${index+1}.`);
    }
  };
  const start=(event:PointerEvent<HTMLButtonElement>,item:Item,mode:Session['mode'])=>{
    if(!editable||event.button!==0||!event.isPrimary||session.current||!grid.current)return;
    const tile=event.currentTarget.closest<HTMLElement>('[data-chart-tile]');if(!tile)return;
    event.preventDefault();event.currentTarget.focus({preventScroll:true});
    const scroller=scrollParent(tile),isDocument=scroller===document.scrollingElement;
    const scrollRect=isDocument?{top:0,bottom:window.innerHeight}:scroller.getBoundingClientRect();
    const original=current.current.sizes[item.id]||defaults(item.id);
    session.current={id:item.id,mode,pointer:event.pointerId,handle:event.currentTarget,tile,startX:event.clientX,startY:event.clientY,x:event.clientX,y:event.clientY,startScroll:scroller.scrollTop,scroller,rect:tile.getBoundingClientRect(),gridRect:grid.current.getBoundingClientRect(),scrollRect,siblings:Array.from(grid.current.querySelectorAll<HTMLElement>('[data-chart-tile]')).map(node=>({id:node.dataset.chartTile!,node,rect:node.getBoundingClientRect()})),original,size:original,destination:null,moved:false,lastFrame:performance.now()};
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const move=(event:PointerEvent<HTMLButtonElement>)=>{
    const active=session.current;if(!active||active.pointer!==event.pointerId)return;
    active.x=event.clientX;active.y=event.clientY;
    if(!active.moved&&Math.hypot(active.x-active.startX,active.y-active.startY)<5)return;
    active.moved=true;active.tile.dataset.manipulating=active.mode;
    grid.current?.setAttribute('data-manipulating',active.mode);
    if(!frame.current)frame.current=requestAnimationFrame(tick);
  };
  useEffect(()=>{
    const escape=(event:globalThis.KeyboardEvent)=>{if(event.key==='Escape'&&session.current){event.preventDefault();finish(true);}};
    document.addEventListener('keydown',escape);
    return()=>{document.removeEventListener('keydown',escape);if(frame.current)cancelAnimationFrame(frame.current);const active=session.current;if(active?.handle.hasPointerCapture(active.pointer))active.handle.releasePointerCapture(active.pointer);session.current=null;};
  },[]);
  const keyMove=(event:KeyboardEvent<HTMLButtonElement>,item:Item)=>{
    if(!editable||!event.altKey||!['ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(event.key))return;
    event.preventDefault();const index=items.findIndex(row=>row.id===item.id);const next=clamp(index+(['ArrowUp','ArrowLeft'].includes(event.key)?-1:1),0,items.length-1);
    if(next!==index){restoreFocus.current=event.currentTarget;onMove(item.id,next);setStatus(`«${item.title}» movida a la posición ${next+1}.`);}
  };
  const keyResize=(event:KeyboardEvent<HTMLButtonElement>,item:Item)=>{
    if(!editable||!['ArrowUp','ArrowDown','ArrowLeft','ArrowRight','Home'].includes(event.key))return;
    event.preventDefault();if(event.key==='Home'){onSize(item.id,null);setStatus('Tamaño original restaurado.');return;}
    const size=sizes[item.id]||defaults(item.id);
    onSize(item.id,{columns:clamp(size.columns+(event.key==='ArrowRight'?1:event.key==='ArrowLeft'?-1:0),6,12),height:clamp(size.height+(event.key==='ArrowDown'?40:event.key==='ArrowUp'?-40:0),240,800)});
    setStatus(`Tamaño de «${item.title}» actualizado.`);
  };
  const pointerHandlers={onPointerMove:move,onPointerUp:(event:PointerEvent<HTMLButtonElement>)=>{if(session.current?.pointer===event.pointerId)finish();},onPointerCancel:(event:PointerEvent<HTMLButtonElement>)=>{if(session.current?.pointer===event.pointerId)finish(true);},onLostPointerCapture:(event:PointerEvent<HTMLButtonElement>)=>{if(session.current?.pointer===event.pointerId)finish(true);}};
  return <div className={styles.chartCanvas}>
    {editable&&<p id={hint} className={styles.chartGestureHint}>Arrastra desde «Mover» y ajusta el tamaño desde la esquina. Con teclado: Alt + flechas para mover; flechas en la esquina para cambiar el tamaño.</p>}
    <section ref={grid} className={styles.chartGrid} aria-label="Gráficas del tablero">
      {items.map(item=>{const size=sizes[item.id]||defaults(item.id);return <div key={item.id} className={styles.chartTile} data-chart-tile={item.id} style={{'--bi-columns':size.columns,'--bi-plot-height':size.height+'px'} as CSSProperties}>
        {editable&&<div className={styles.chartTileBar}><button type="button" className={styles.chartDragHandle} aria-label={'Mover '+item.title} aria-describedby={hint} onPointerDown={event=>start(event,item,'move')} onKeyDown={event=>keyMove(event,item)} {...pointerHandlers}><GripVertical size={15} aria-hidden="true"/><span>Mover</span></button><button type="button" className={styles.chartSizeReset} aria-label={'Restaurar tamaño de '+item.title} title="Restaurar tamaño" onClick={()=>{onSize(item.id,null);setStatus('Tamaño original restaurado.');}}><RotateCcw size={13} aria-hidden="true"/></button></div>}
        <div className={styles.chartTileContent}>{item.node}</div>
        {editable&&<button type="button" className={styles.chartResizeHandle} aria-label={'Cambiar tamaño de '+item.title} aria-describedby={hint} title="Arrastra para cambiar el tamaño" onPointerDown={event=>start(event,item,'resize')} onKeyDown={event=>keyResize(event,item)} {...pointerHandlers}><MoveDiagonal2 size={18} aria-hidden="true"/></button>}
      </div>;})}
    </section><p className={styles.chartGestureStatus} role="status">{status}</p>
  </div>;
}
