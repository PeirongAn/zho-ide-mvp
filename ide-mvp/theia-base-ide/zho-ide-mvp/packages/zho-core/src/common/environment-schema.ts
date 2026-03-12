/**
 * Environment Schema — 环境元数据接口
 *
 * 描述任务场地的空间结构、区域划分、障碍物和通信条件。
 */

export interface ZoneBoundary {
    type: 'polygon' | 'circle' | 'rectangle';
    points?: Array<{ x: number; y: number }>;
    center?: { x: number; y: number };
    radius?: number;
}

export interface Zone {
    zone_id: string;
    type: 'entry' | 'corridor' | 'room' | 'open_area' | 'hazard' | (string & {});
    explored: boolean;
    threat_level: 'none' | 'low' | 'medium' | 'high' | 'unknown';
    boundary: ZoneBoundary;
    properties?: Record<string, any>;
}

export interface Obstacle {
    id: string;
    type: string;
    position: { x: number; y: number; z: number };
    extent?: { x: number; y: number; z: number };
    traversable: boolean;
    material?: string;
    is_static?: boolean;
}

export interface EnvironmentMetadata {
    map_id: string;
    type: 'unknown_indoor' | 'unknown_outdoor' | 'known_facility' | (string & {});
    zones: Zone[];
    known_obstacles: Obstacle[];
    comm_conditions: 'normal' | 'degraded' | 'denied';
}
