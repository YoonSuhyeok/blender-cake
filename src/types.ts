export type ZoomLevel = 0.5 | 1 | 2 | 3;

export interface LensSpec {
  zoom: ZoomLevel;
  label: string;
  mm: number;
  name: string;
}

export const LENS_SPECS: Record<ZoomLevel, LensSpec> = {
  0.5: { zoom: 0.5, label: '0.5x', mm: 13, name: '초광각' },
  1: { zoom: 1, label: '1x', mm: 26, name: '광각' },
  2: { zoom: 2, label: '2x', mm: 52, name: '표준' },
  3: { zoom: 3, label: '3x', mm: 77, name: '망원' },
};

export const ZOOM_OPTIONS: ZoomLevel[] = [0.5, 1, 2, 3];

export interface CameraState {
  /** Distance from subject in meters (0.9 ~ 8.0) */
  distance: number;
  /** Lateral offset in meters (-2.6 ~ +2.6) */
  offsetX: number;
  /** Camera height from ground in meters (0.45 ~ 1.80) */
  height: number;
  /** Camera pitch angle in degrees (-25 ~ +25; positive = tilted up) */
  tilt: number;
  /** Selected optical zoom */
  zoom: ZoomLevel;
  /** Exposure compensation EV (-2.0 ~ +2.0) */
  exposure: number;
  /** Simulated aperture f-stop (controls background bokeh) */
  aperture: ApertureValue;
}

export type ViewMode = 'top' | 'side';

export type BackgroundStyle = 'photo' | 'illust' | 'vector';

export type CameraMode = 'sim' | 'live';

export type ApertureValue = 1.4 | 2.0 | 2.8 | 5.6 | 11;

export const APERTURE_OPTIONS: ApertureValue[] = [1.4, 2.0, 2.8, 5.6, 11];

export type MissionId = 'mission1' | 'mission2' | 'free';

export interface ScoreBreakdownItem {
  label: string;
  score: number;
  max: number;
  passed: boolean;
}

export interface EvaluationResult {
  score: number;
  passed: boolean;
  title: string;
  feedback: string;
  breakdown: ScoreBreakdownItem[];
  beforeState: CameraState;
  afterState: CameraState;
  missionId: MissionId;
  capturedImageUrl?: string;
}

export interface MissionConfig {
  id: MissionId;
  shortTitle: string;
  title: string;
  objective: string;
  defaultViewMode: ViewMode;
  initialState: CameraState;
}
