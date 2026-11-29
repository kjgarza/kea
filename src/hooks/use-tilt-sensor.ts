"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  createTiltDetector,
  platformSignFor,
  type PlatformSign,
  type TiltDetector,
  type TiltEvent,
  type TiltSample,
} from "@/lib/game/tilt/detector";
import {
  createRotationTracker,
  type CardRotation,
  type RotationTracker,
} from "@/lib/game/tilt/orientation";

/** Without a single reading this long after the sensors start, tilt is treated as unavailable. */
export const NO_READINGS_MS = 1000;
/** Calibration uses the readings from the last stretch of the countdown, once the phone is in place. */
export const CALIBRATION_WINDOW_MS = 2000;
/** Fewer readings than this in the calibration window and the resting angle can't be trusted. */
export const MIN_CALIBRATION_SAMPLES = 30;

/**
 * - idle: not listening
 * - starting: waiting for motion access or the first reading (the view waits here; no countdown yet)
 * - listening: readings are arriving
 * - fallback: no motion access, no sensor or no readings; play with buttons
 */
export type TiltStatus = "idle" | "starting" | "listening" | "fallback";

interface TiltSensorOptions {
  /** A tilt completed (after calibration only). */
  onTilt: (event: TiltEvent) => void;
}

type MotionEventCtor = typeof DeviceMotionEvent & {
  requestPermission?: () => Promise<"granted" | "denied">;
};

function readScreenAngle(): number {
  if (typeof screen !== "undefined" && screen.orientation) return screen.orientation.angle;
  const legacy = (window as Window & { orientation?: number }).orientation;
  return legacy ?? 0;
}

/**
 * The browser side of forehead mode: motion access (asked inside the Start
 * turn tap), the `devicemotion` subscription, the screen wake lock, the
 * fallback decision, and feeding the pure detector and card-orientation code.
 * Everything is released by `stop()` and on unmount.
 */
export function useTiltSensor({ onTilt }: TiltSensorOptions) {
  const [status, setStatus] = useState<TiltStatus>("idle");
  const [rotation, setRotation] = useState<CardRotation>(0);

  const onTiltRef = useRef(onTilt);
  useEffect(() => {
    onTiltRef.current = onTilt;
  });

  const signRef = useRef<PlatformSign>(-1);
  const detectorRef = useRef<TiltDetector | null>(null);
  const trackerRef = useRef<RotationTracker | null>(null);
  const calibratingRef = useRef<TiltSample[] | null>(null);
  const listenerRef = useRef<((e: DeviceMotionEvent) => void) | null>(null);
  const noReadingsTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const wakeLockRef = useRef<WakeLockSentinel | null>(null);
  const wantWakeLock = useRef(false);
  /** Bumped by stop(), so a late permission answer from a stopped session is ignored. */
  const generation = useRef(0);

  const releaseWakeLock = useCallback(() => {
    wantWakeLock.current = false;
    const lock = wakeLockRef.current;
    wakeLockRef.current = null;
    void lock?.release().catch(() => {});
  }, []);

  const acquireWakeLock = useCallback(async () => {
    wantWakeLock.current = true;
    const mine = generation.current;
    try {
      if (!navigator.wakeLock || wakeLockRef.current || document.visibilityState !== "visible") return;
      const lock = await navigator.wakeLock.request("screen");
      // A request that resolves after stop() (or after a newer begin()) must not keep the screen on.
      if (!wantWakeLock.current || generation.current !== mine) {
        void lock.release().catch(() => {});
        return;
      }
      wakeLockRef.current = lock;
      lock.addEventListener("release", () => {
        if (wakeLockRef.current === lock) wakeLockRef.current = null;
      });
    } catch {
      // Not allowed (battery saver, no support): the screen may dim; play goes on.
    }
  }, []);

  const unsubscribe = useCallback(() => {
    if (listenerRef.current) window.removeEventListener("devicemotion", listenerRef.current);
    listenerRef.current = null;
    if (noReadingsTimer.current) clearTimeout(noReadingsTimer.current);
    noReadingsTimer.current = null;
  }, []);

  const stop = useCallback(() => {
    generation.current += 1;
    unsubscribe();
    releaseWakeLock();
    calibratingRef.current = null;
    detectorRef.current = null;
    setStatus("idle");
  }, [unsubscribe, releaseWakeLock]);

  // The screen still has to stay on while the group taps the buttons, so the wake lock is kept.
  const toFallback = useCallback(() => {
    unsubscribe();
    detectorRef.current = null;
    calibratingRef.current = null;
    setStatus("fallback");
  }, [unsubscribe]);

  const subscribe = useCallback(() => {
    const sign = signRef.current;
    trackerRef.current = createRotationTracker(sign);
    const handler = (e: DeviceMotionEvent) => {
      const g = e.accelerationIncludingGravity;
      if (!g || g.x == null || g.y == null || g.z == null) return;
      const sample: TiltSample = { t: performance.now(), gx: g.x, gy: g.y, gz: g.z };
      if (noReadingsTimer.current) {
        clearTimeout(noReadingsTimer.current);
        noReadingsTimer.current = null;
        setStatus("listening");
      }
      calibratingRef.current?.push(sample);
      const turned = trackerRef.current?.push(sample, readScreenAngle());
      if (turned !== undefined) setRotation(turned);
      const event = detectorRef.current?.push(sample);
      if (event) onTiltRef.current(event);
    };
    listenerRef.current = handler;
    window.addEventListener("devicemotion", handler);
    noReadingsTimer.current = setTimeout(toFallback, NO_READINGS_MS);
  }, [toFallback]);

  /**
   * Start listening. Call this synchronously inside the Start turn tap: iOS
   * only shows its motion access prompt (and only lets the wake lock and audio
   * start) from a user gesture. Safe to call again for every turn.
   */
  const begin = useCallback(() => {
    stop();
    const mine = generation.current;
    setRotation(0);
    const Motion = (typeof DeviceMotionEvent === "undefined" ? undefined : DeviceMotionEvent) as
      | MotionEventCtor
      | undefined;
    if (!Motion) {
      setStatus("fallback");
      return;
    }
    const needsPermission = typeof Motion.requestPermission === "function";
    signRef.current = platformSignFor(needsPermission);
    setStatus("starting");
    void acquireWakeLock();

    if (!needsPermission) {
      subscribe();
      return;
    }
    // Called here, in the tap, before anything is awaited.
    Motion.requestPermission!()
      .then((state) => {
        if (generation.current !== mine) return;
        if (state === "granted") subscribe();
        else toFallback();
      })
      .catch(() => {
        if (generation.current === mine) toFallback();
      });
  }, [stop, acquireWakeLock, subscribe, toFallback]);

  /** Start recording the resting angle (the countdown). */
  const beginCalibration = useCallback(() => {
    detectorRef.current = null;
    calibratingRef.current = [];
  }, []);

  /**
   * Set the resting angle from the end of the countdown and start scoring tilts.
   * Returns false (and scores nothing) when too few readings arrived to trust it.
   */
  const finishCalibration = useCallback((): boolean => {
    const samples = calibratingRef.current ?? [];
    calibratingRef.current = null;
    const last = samples[samples.length - 1];
    const recent = last ? samples.filter((s) => s.t >= last.t - CALIBRATION_WINDOW_MS) : [];
    const detector = createTiltDetector(signRef.current);
    if (recent.length < MIN_CALIBRATION_SAMPLES) {
      detectorRef.current = null;
      return false;
    }
    detector.calibrate(recent);
    detectorRef.current = detector.restAngle === null ? null : detector;
    return detectorRef.current !== null;
  }, []);

  // Coming back to the page re-takes the wake lock the browser dropped.
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === "visible" && wantWakeLock.current) void acquireWakeLock();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [acquireWakeLock]);

  // Leaving the screen (exit, restart, unmount) lets go of the sensors and the screen.
  useEffect(() => stop, [stop]);

  return { status, rotation, begin, stop, giveUp: toFallback, beginCalibration, finishCalibration };
}
