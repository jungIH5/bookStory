import React, { useRef, useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, Modal } from 'react-native';
import { CameraView, useCameraPermissions, BarcodeScanningResult } from 'expo-camera';
import { X } from 'lucide-react-native';
import { Colors, Spacing, FontSize, BorderRadius } from '@/constants/theme';

const ISBN_PATTERN = /^(978|979)\d{10}$/;

export default function BarcodeScanModal({ visible, onClose, onDetected }: {
  visible: boolean;
  onClose: () => void;
  onDetected: (isbn: string) => void;
}) {
  const [permission, requestPermission] = useCameraPermissions();
  const [error, setError] = useState('');
  const handledRef = useRef(false);

  const handleShow = () => {
    handledRef.current = false;
    setError('');
    if (!permission?.granted) requestPermission();
  };

  const handleScanned = (result: BarcodeScanningResult) => {
    if (handledRef.current) return;
    const isbn = result.data?.replace(/\D/g, '');
    if (!isbn || !ISBN_PATTERN.test(isbn)) return;
    handledRef.current = true;
    onDetected(isbn);
  };

  return (
    <Modal visible={visible} animationType="slide" onShow={handleShow} onRequestClose={onClose}>
      <View style={styles.container}>
        {!permission ? null : !permission.granted ? (
          <View style={styles.center}>
            <Text style={styles.permText}>바코드 스캔을 위해 카메라 권한이 필요합니다.</Text>
            <TouchableOpacity style={styles.permBtn} onPress={requestPermission}>
              <Text style={styles.permBtnText}>권한 허용하기</Text>
            </TouchableOpacity>
          </View>
        ) : (
          <>
            <CameraView
              style={styles.camera}
              facing="back"
              barcodeScannerSettings={{ barcodeTypes: ['ean13'] }}
              onBarcodeScanned={handleScanned}
            />
            <View style={styles.overlay} pointerEvents="none">
              <View style={styles.frame} />
              <Text style={styles.hint}>책 뒷면의 바코드를 프레임 안에 맞춰주세요</Text>
            </View>
            {!!error && <Text style={styles.errorText}>{error}</Text>}
          </>
        )}
        <TouchableOpacity style={styles.closeBtn} onPress={onClose}>
          <X size={22} color="white" />
        </TouchableOpacity>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: 'black' },
  camera: { flex: 1 },
  overlay: {
    position: 'absolute', top: 0, left: 0, right: 0, bottom: 0,
    alignItems: 'center', justifyContent: 'center', gap: Spacing.lg,
  },
  frame: {
    width: '78%', height: 140, borderWidth: 2, borderColor: 'white',
    borderRadius: BorderRadius.md, backgroundColor: 'rgba(255,255,255,0.05)',
  },
  hint: {
    color: 'white', fontSize: FontSize.sm, fontWeight: '700',
    backgroundColor: 'rgba(0,0,0,0.4)', paddingHorizontal: Spacing.md, paddingVertical: 8,
    borderRadius: BorderRadius.full,
  },
  errorText: {
    position: 'absolute', bottom: 60, alignSelf: 'center',
    color: 'white', fontSize: FontSize.sm, fontWeight: '700',
  },
  closeBtn: {
    position: 'absolute', top: 56, right: Spacing.md,
    width: 40, height: 40, borderRadius: 20,
    backgroundColor: 'rgba(0,0,0,0.5)', alignItems: 'center', justifyContent: 'center',
  },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: Spacing.md, padding: Spacing.xl },
  permText: { color: 'white', fontSize: FontSize.sm, textAlign: 'center', lineHeight: 20 },
  permBtn: { backgroundColor: Colors.primary, borderRadius: BorderRadius.md, paddingHorizontal: Spacing.lg, paddingVertical: 10 },
  permBtnText: { color: 'white', fontWeight: '800', fontSize: FontSize.sm },
});
