'use client';
import {useCallback,useEffect,useRef,useState} from 'react';

const tones={chime:[659,880],ping:[880],double:[520,520]};

export function useAlertSound(game, keys) {
  const [sound,setSound]=useState('chime');
  const [volume,setVolume]=useState(80);
  const audio=useRef(null);
  const seen=useRef({room:null,keys:new Set()});
  useEffect(()=>{
    const saved=localStorage.getItem('vanish.alertSound');
    if(saved==='off'||Object.hasOwn(tones,saved))setSound(saved);
    const savedVolume=localStorage.getItem('vanish.alertVolume');
    if(savedVolume!==null&&/^\d{1,3}$/.test(savedVolume)&&Number(savedVolume)<=100)setVolume(Number(savedVolume));
    function unlock(){
      try {
        const Audio=window.AudioContext||window.webkitAudioContext;
        if(Audio)audio.current??=new Audio();
        if(audio.current?.state==='suspended')void audio.current.resume().catch(()=>{});
      } catch {}
    }
    document.addEventListener('pointerdown',unlock);
    document.addEventListener('keydown',unlock);
    return ()=>{
      document.removeEventListener('pointerdown',unlock);
      document.removeEventListener('keydown',unlock);
      if(audio.current)void audio.current.close().catch(()=>{});
      audio.current=null;
    };
  },[]);
  const play=useCallback((choice,level=volume)=>{
    const context=audio.current;
    if(!context||level===0||!Object.hasOwn(tones,choice))return;
    void context.resume().then(()=>{
      const start=context.currentTime+.02;
      tones[choice].forEach((pitch,i)=>{
        const oscillator=context.createOscillator(),gain=context.createGain(),at=start+i*.15;
        oscillator.frequency.value=pitch;
        gain.gain.setValueAtTime(.0001,at);
        gain.gain.exponentialRampToValueAtTime(.6*level/100,at+.02);
        gain.gain.exponentialRampToValueAtTime(.0001,at+.13);
        oscillator.connect(gain);gain.connect(context.destination);
        oscillator.onended=()=>{oscillator.disconnect();gain.disconnect()};
        oscillator.start(at);oscillator.stop(at+.14);
      });
    }).catch(()=>{});
  },[volume]);
  const room=game?`${game.code}:${game.meId}`:null;
  const fingerprint=JSON.stringify(keys);
  useEffect(()=>{
    if(seen.current.room!==room)seen.current={room,keys:new Set()};
    const current=JSON.parse(fingerprint);
    const changed=current.some(key=>!seen.current.keys.has(key));
    for(const key of current)seen.current.keys.add(key);
    if(changed)play(sound);
  },[room,fingerprint,sound,play]);
  return {sound,volume,play,
    changeSound(value){setSound(value);localStorage.setItem('vanish.alertSound',value);play(value)},
    changeVolume(value){setVolume(value);localStorage.setItem('vanish.alertVolume',String(value))},
  };
}
