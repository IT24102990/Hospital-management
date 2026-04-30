import React, { useState, useRef, useEffect } from 'react';
import { useParams } from 'react-router-dom';
import { authAPI } from '../api';
import { Camera, RefreshCw, CheckCircle, XCircle } from 'lucide-react';

const FaceVerifyMobile = () => {
    const { sessionId } = useParams();
    const [cameraStream, setCameraStream] = useState(null);
    const [capturedImage, setCapturedImage] = useState(null);
    const [loading, setLoading] = useState(false);
    const [status, setStatus] = useState('idle'); // idle, success, error
    const [errorMessage, setErrorMessage] = useState('');
    const videoRef = useRef(null);
    const canvasRef = useRef(null);

    useEffect(() => {
        startCamera();
        return () => stopCamera();
    }, []);

    useEffect(() => {
        if (cameraStream && videoRef.current) {
            videoRef.current.srcObject = cameraStream;
        }
    }, [cameraStream]);

    const startCamera = async () => {
        try {
            const stream = await navigator.mediaDevices.getUserMedia({ 
                video: { facingMode: 'user' } 
            });
            setCameraStream(stream);
            setStatus('idle');
        } catch (err) {
            console.error('Camera access failed:', err);
            setErrorMessage('Could not access camera. Please allow permissions.');
            setStatus('error');
        }
    };

    const stopCamera = () => {
        if (cameraStream) {
            cameraStream.getTracks().forEach(track => track.stop());
            setCameraStream(null);
        }
    };

    const capturePhoto = () => {
        if (videoRef.current && canvasRef.current) {
            const video = videoRef.current;
            const canvas = canvasRef.current;
            canvas.width = video.videoWidth;
            canvas.height = video.videoHeight;
            const ctx = canvas.getContext('2d');
            ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
            const dataUrl = canvas.toDataURL('image/jpeg', 0.8);
            setCapturedImage(dataUrl);
            stopCamera();
        }
    };


    const handleVerify = async () => {
        if (!capturedImage) return;
        setLoading(true);
        try {
            await authAPI.verifyQrSession({
                sessionId,
                liveImage: capturedImage
            });
            setStatus('success');
        } catch (error) {
            setErrorMessage(error.response?.data?.error || 'Verification failed');
            setStatus('error');
        } finally {
            setLoading(false);
        }
    };

    const reset = () => {
        setCapturedImage(null);
        setStatus('idle');
        startCamera();
    };

    return (
        <div style={{ 
            minHeight: '100vh', 
            display: 'flex', 
            flexDirection: 'column', 
            alignItems: 'center', 
            padding: '2rem',
            background: '#1e293b',
            color: 'white',
            fontFamily: 'system-ui, sans-serif'
        }}>
            <h1 style={{ marginBottom: '1.5rem', textAlign: 'center' }}>Face ID Verification</h1>
            
            <div style={{ 
                width: '100%', 
                maxWidth: '400px', 
                background: '#0f172a', 
                borderRadius: '1rem', 
                overflow: 'hidden',
                boxShadow: '0 10px 25px rgba(0,0,0,0.5)',
                position: 'relative'
            }}>
                {status === 'idle' && (
                    <>
                        {!capturedImage ? (
                            <div style={{ position: 'relative' }}>
                                <video 
                                    ref={videoRef} 
                                    autoPlay 
                                    playsInline 
                                    muted
                                    style={{ width: '100%', display: 'block', transform: 'scaleX(-1)', minHeight: '200px', background: '#000' }} 
                                />
                                <div style={{ 
                                    position: 'absolute', 
                                    bottom: '1.5rem', 
                                    left: '50%', 
                                    transform: 'translateX(-50%)',
                                    display: 'flex',
                                    flexDirection: 'column',
                                    gap: '1rem',
                                    width: '80%'
                                }}>
                                    <button
                                        className="btn btn-primary"
                                        style={{ 
                                            borderRadius: '2rem',
                                            padding: '0.75rem 2rem',
                                            display: 'flex',
                                            alignItems: 'center',
                                            justifyContent: 'center',
                                            gap: '0.5rem'
                                        }}
                                        onClick={capturePhoto}
                                    >
                                        <Camera size={20} />
                                        Capture Photo
                                    </button>
                                    
                                </div>
                            </div>
                        ) : (
                            <div style={{ padding: '1rem' }}>
                                <img 
                                    src={capturedImage} 
                                    alt="Captured" 
                                    style={{ width: '100%', borderRadius: '0.5rem', marginBottom: '1.5rem', transform: 'scaleX(-1)' }} 
                                />
                                <div style={{ display: 'flex', gap: '1rem' }}>
                                    <button
                                        className="btn btn-ghost"
                                        style={{ flex: 1, border: '1px solid #334155' }}
                                        onClick={reset}
                                    >
                                        <RefreshCw size={18} />
                                        Retake
                                    </button>
                                    <button
                                        className="btn btn-primary"
                                        style={{ flex: 2 }}
                                        onClick={handleVerify}
                                        disabled={loading}
                                    >
                                        {loading ? 'Verifying...' : 'Verify Face'}
                                    </button>
                                </div>
                            </div>
                        )}
                    </>
                )}

                {status === 'success' && (
                    <div style={{ padding: '3rem 2rem', textAlign: 'center' }}>
                        <CheckCircle size={64} color="#10b981" style={{ marginBottom: '1rem' }} />
                        <h2 style={{ marginBottom: '0.5rem' }}>Success!</h2>
                        <p style={{ color: '#94a3b8' }}>Verification complete. You can now access the system on your computer.</p>
                    </div>
                )}

                {status === 'error' && (
                    <div style={{ padding: '3rem 2rem', textAlign: 'center' }}>
                        <XCircle size={64} color="#ef4444" style={{ marginBottom: '1rem' }} />
                        <h2 style={{ marginBottom: '0.5rem' }}>Error</h2>
                        <p style={{ color: '#94a3b8', marginBottom: '1.5rem' }}>{errorMessage}</p>
                        <button
                            className="btn btn-primary"
                            onClick={reset}
                        >
                            Try Again
                        </button>
                    </div>
                )}
            </div>
            
            <p style={{ marginTop: '2rem', color: '#64748b', fontSize: '0.85rem', textAlign: 'center' }}>
                This verification session is secure and time-limited.
            </p>
            <canvas ref={canvasRef} style={{ display: 'none' }} />
        </div>
    );
};

export default FaceVerifyMobile;
