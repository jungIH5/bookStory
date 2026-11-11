import React, { useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { X, ScanLine } from 'lucide-react';
import { BrowserMultiFormatReader } from '@zxing/browser';
import { NotFoundException } from '@zxing/library';

// ISBN-13은 바코드(EAN-13)로 찍히면 978 또는 979로 시작하는 13자리 숫자다.
const ISBN_RE = /^(978|979)\d{10}$/;

export default function BarcodeScanModal({ onDetected, onClose }) {
  const videoRef = useRef(null);
  const controlsRef = useRef(null);
  const detectedRef = useRef(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    const reader = new BrowserMultiFormatReader();

    reader.decodeFromConstraints(
      { video: { facingMode: 'environment' } },
      videoRef.current,
      (result, err, controls) => {
        controlsRef.current = controls;
        if (cancelled || detectedRef.current) return;
        if (result) {
          const text = result.getText().replace(/[^0-9]/g, '');
          if (ISBN_RE.test(text)) {
            detectedRef.current = true;
            controls.stop();
            onDetected(text);
          }
          // ISBN 형식이 아닌 바코드(다른 상품 등)를 읽은 경우는 계속 스캔한다.
        } else if (err && !(err instanceof NotFoundException)) {
          // NotFoundException은 "이번 프레임엔 바코드가 안 보였다"는 정상적인 매 프레임 신호라 무시하고,
          // 그 외(카메라 권한 거부 등)만 진짜 에러로 표시한다.
          setError('카메라를 사용할 수 없습니다. 브라우저 권한을 확인해주세요.');
        }
      }
    ).catch(() => {
      if (!cancelled) setError('카메라에 접근할 수 없습니다. 브라우저 권한을 확인해주세요.');
    });

    return () => {
      cancelled = true;
      controlsRef.current?.stop();
    };
  }, [onDetected]);

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      style={{ position: 'fixed', inset: 0, zIndex: 9300, background: 'rgba(15,10,30,0.92)', backdropFilter: 'blur(4px)', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: '1.5rem' }}
      onClick={onClose}
    >
      <button
        onClick={onClose}
        style={{ position: 'absolute', top: '1.5rem', right: '1.5rem', width: '2.5rem', height: '2.5rem', borderRadius: '9999px', background: 'rgba(255,255,255,0.1)', border: '1px solid rgba(255,255,255,0.2)', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', color: 'white' }}
      >
        <X size={18} />
      </button>

      <div onClick={e => e.stopPropagation()} style={{ width: '100%', maxWidth: '420px' }}>
        <div style={{ position: 'relative', width: '100%', aspectRatio: '3 / 4', borderRadius: '1.5rem', overflow: 'hidden', border: '2.5px solid rgba(167, 139, 250,0.4)', background: '#000' }}>
          <video ref={videoRef} muted playsInline style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
          {/* 스캔 가이드 프레임 — 바깥을 어둡게 눌러 바코드를 어디에 맞춰야 할지 보여준다 */}
          <div style={{ position: 'absolute', inset: '30% 8%', border: '3px solid #A78BFA', borderRadius: '0.75rem', boxShadow: '0 0 0 2000px rgba(0,0,0,0.4)', pointerEvents: 'none' }} />
        </div>
        <div style={{ textAlign: 'center', marginTop: '1.25rem' }}>
          <p style={{ color: 'white', fontWeight: 800, fontSize: '0.9375rem', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.5rem' }}>
            <ScanLine size={16} style={{ color: '#A78BFA' }} />
            책 뒷면의 바코드를 네모 칸 안에 비춰주세요
          </p>
          {error && <p style={{ color: '#ff9a9a', fontSize: '0.8125rem', fontWeight: 700, marginTop: '0.75rem' }}>{error}</p>}
        </div>
      </div>
    </motion.div>
  );
}
