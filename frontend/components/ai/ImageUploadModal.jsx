"use client";

import { useState, useRef } from "react";
import { X, Upload, Camera, Image as ImageIcon, Loader2 } from "lucide-react";

/**
 * Image Upload Modal Component
 * Allows users to upload or capture images for product recognition
 */
export default function ImageUploadModal({ isOpen, onClose, onImageSelected }) {
  const [selectedImage, setSelectedImage] = useState(null);
  const [preview, setPreview] = useState(null);
  const [captureMode, setCaptureMode] = useState(false);
  const [cameraStream, setCameraStream] = useState(null);
  const fileInputRef = useRef(null);
  const videoRef = useRef(null);
  const canvasRef = useRef(null);

  if (!isOpen) return null;

  // Handle file selection
  const handleFileSelect = (e) => {
    const file = e.target.files[0];
    if (!file) return;

    // Validate file type
    if (!file.type.startsWith("image/")) {
      alert("Please select a valid image file");
      return;
    }

    // Validate file size (max 5MB)
    if (file.size > 5 * 1024 * 1024) {
      alert("Image size must be less than 5MB");
      return;
    }

    setSelectedImage(file);

    // Create preview
    const reader = new FileReader();
    reader.onload = (e) => {
      setPreview(e.target.result);
    };
    reader.readAsDataURL(file);
  };

  // Start camera capture
  const startCamera = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "environment", width: 1280, height: 720 },
      });
      setCameraStream(stream);
      setCaptureMode(true);

      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        videoRef.current.play();
      }
    } catch (err) {
      console.error("Camera access error:", err);
      alert("Could not access camera. Please check permissions.");
    }
  };

  // Stop camera
  const stopCamera = () => {
    if (cameraStream) {
      cameraStream.getTracks().forEach((track) => track.stop());
      setCameraStream(null);
    }
    setCaptureMode(false);
  };

  // Capture photo from camera
  const capturePhoto = () => {
    const video = videoRef.current;
    const canvas = canvasRef.current;

    if (!video || !canvas) return;

    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;

    const ctx = canvas.getContext("2d");
    ctx.drawImage(video, 0, 0);

    canvas.toBlob(
      (blob) => {
        const file = new File([blob], "camera-capture.jpg", { type: "image/jpeg" });
        setSelectedImage(file);
        setPreview(canvas.toDataURL("image/jpeg"));
        stopCamera();
      },
      "image/jpeg",
      0.9
    );
  };

  // Confirm and send image
  const handleConfirm = () => {
    if (selectedImage && preview) {
      onImageSelected({
        file: selectedImage,
        preview: preview,
      });
      handleClose();
    }
  };

  // Close modal and cleanup
  const handleClose = () => {
    stopCamera();
    setSelectedImage(null);
    setPreview(null);
    setCaptureMode(false);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-lg mx-4 overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between p-4 border-b border-ink/10">
          <h3 className="text-lg font-semibold text-ink">Upload Product Image</h3>
          <button
            onClick={handleClose}
            className="p-2 rounded-full hover:bg-ink/5 transition-colors"
          >
            <X size={20} className="text-ink-muted" />
          </button>
        </div>

        {/* Content */}
        <div className="p-6">
          {!captureMode && !preview && (
            <div className="space-y-4">
              {/* Upload from file */}
              <button
                onClick={() => fileInputRef.current?.click()}
                className="w-full flex items-center gap-3 p-4 rounded-xl border-2 border-dashed border-ink/20 hover:border-brand hover:bg-brand/5 transition-all"
              >
                <div className="w-12 h-12 rounded-full bg-brand/10 flex items-center justify-center">
                  <Upload size={24} className="text-brand" />
                </div>
                <div className="text-left">
                  <div className="font-semibold text-ink">Choose from Gallery</div>
                  <div className="text-sm text-ink-muted">JPG, PNG, or WEBP (max 5MB)</div>
                </div>
              </button>

              <input
                ref={fileInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={handleFileSelect}
                className="hidden"
              />

              {/* Camera capture */}
              <button
                onClick={startCamera}
                className="w-full flex items-center gap-3 p-4 rounded-xl border-2 border-dashed border-ink/20 hover:border-brand hover:bg-brand/5 transition-all"
              >
                <div className="w-12 h-12 rounded-full bg-brand/10 flex items-center justify-center">
                  <Camera size={24} className="text-brand" />
                </div>
                <div className="text-left">
                  <div className="font-semibold text-ink">Take a Photo</div>
                  <div className="text-sm text-ink-muted">Use your camera to capture</div>
                </div>
              </button>
            </div>
          )}

          {/* Camera view */}
          {captureMode && !preview && (
            <div className="space-y-4">
              <div className="relative rounded-xl overflow-hidden bg-black">
                <video
                  ref={videoRef}
                  autoPlay
                  playsInline
                  className="w-full h-auto"
                />
              </div>
              <div className="flex gap-3">
                <button
                  onClick={stopCamera}
                  className="flex-1 py-3 px-4 rounded-xl border border-ink/20 text-ink-muted hover:bg-ink/5 font-medium transition-colors"
                >
                  Cancel
                </button>
                <button
                  onClick={capturePhoto}
                  className="flex-1 py-3 px-4 rounded-xl bg-brand text-white hover:bg-brand-dark font-semibold transition-colors"
                >
                  Capture Photo
                </button>
              </div>
            </div>
          )}

          {/* Preview */}
          {preview && (
            <div className="space-y-4">
              <div className="relative rounded-xl overflow-hidden border border-ink/10">
                <img src={preview} alt="Preview" className="w-full h-auto" />
              </div>
              <div className="flex gap-3">
                <button
                  onClick={() => {
                    setSelectedImage(null);
                    setPreview(null);
                  }}
                  className="flex-1 py-3 px-4 rounded-xl border border-ink/20 text-ink-muted hover:bg-ink/5 font-medium transition-colors"
                >
                  Choose Another
                </button>
                <button
                  onClick={handleConfirm}
                  className="flex-1 py-3 px-4 rounded-xl bg-brand text-white hover:bg-brand-dark font-semibold transition-colors"
                >
                  Analyze Image
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Hidden canvas for camera capture */}
        <canvas ref={canvasRef} className="hidden" />
      </div>
    </div>
  );
}
