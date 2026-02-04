/**
 * 输出解析器
 * 解析 dotnet build/test 等命令的输出
 */

export interface BuildMessage {
    file: string;
    line: number;
    column: number;
    code: string;
    severity: 'error' | 'warning';
    message: string;
}

export interface BuildResult {
    success: boolean;
    errors: BuildMessage[];
    warnings: BuildMessage[];
    summary: {
        errorCount: number;
        warningCount: number;
    };
}

export interface TestResult {
    success: boolean;
    passed: number;
    failed: number;
    skipped: number;
    total: number;
    duration: number;
    failures: TestFailure[];
}

export interface TestFailure {
    testName: string;
    message: string;
    stackTrace?: string;
}

// MSBuild 输出格式: path(line,col): error/warning CS1234: message
const msbuildPattern = /^(.+?)\((\d+),(\d+)\):\s*(error|warning)\s+(\w+):\s*(.+)$/;

// dotnet test 结果格式
const testPassedPattern = /Passed:\s*(\d+)/;
const testFailedPattern = /Failed:\s*(\d+)/;
const testSkippedPattern = /Skipped:\s*(\d+)/;
const testTotalPattern = /Total:\s*(\d+)/;
const testDurationPattern = /Duration:\s*([\d.]+)\s*(s|ms)/;

/**
 * 解析 dotnet build 输出
 */
export function parseDotnetBuildOutput(output: string): BuildResult {
    const lines = output.split('\n');
    const errors: BuildMessage[] = [];
    const warnings: BuildMessage[] = [];

    for (const line of lines) {
        const trimmedLine = line.trim();
        const match = trimmedLine.match(msbuildPattern);
        
        if (match) {
            const message: BuildMessage = {
                file: match[1],
                line: parseInt(match[2], 10),
                column: parseInt(match[3], 10),
                severity: match[4] as 'error' | 'warning',
                code: match[5],
                message: match[6]
            };

            if (message.severity === 'error') {
                errors.push(message);
            } else {
                warnings.push(message);
            }
        }
    }

    return {
        success: errors.length === 0,
        errors,
        warnings,
        summary: {
            errorCount: errors.length,
            warningCount: warnings.length
        }
    };
}

/**
 * 解析 dotnet test 输出
 */
export function parseDotnetTestOutput(output: string): TestResult {
    let passed = 0;
    let failed = 0;
    let skipped = 0;
    let total = 0;
    let duration = 0;
    const failures: TestFailure[] = [];

    const passedMatch = output.match(testPassedPattern);
    if (passedMatch) passed = parseInt(passedMatch[1], 10);

    const failedMatch = output.match(testFailedPattern);
    if (failedMatch) failed = parseInt(failedMatch[1], 10);

    const skippedMatch = output.match(testSkippedPattern);
    if (skippedMatch) skipped = parseInt(skippedMatch[1], 10);

    const totalMatch = output.match(testTotalPattern);
    if (totalMatch) total = parseInt(totalMatch[1], 10);

    const durationMatch = output.match(testDurationPattern);
    if (durationMatch) {
        duration = parseFloat(durationMatch[1]);
        if (durationMatch[2] === 's') {
            duration *= 1000; // 转换为毫秒
        }
    }

    // 解析失败的测试
    const failurePattern = /Failed\s+(.+?)[\r\n]/g;
    let failMatch;
    while ((failMatch = failurePattern.exec(output)) !== null) {
        failures.push({
            testName: failMatch[1].trim(),
            message: 'Test failed'
        });
    }

    return {
        success: failed === 0,
        passed,
        failed,
        skipped,
        total,
        duration,
        failures
    };
}

/**
 * 解析通用命令输出，提取关键信息
 */
export function parseGenericOutput(output: string): {
    lines: string[];
    hasError: boolean;
    errorLines: string[];
} {
    const lines = output.split('\n').map(l => l.trim()).filter(l => l.length > 0);
    const errorLines = lines.filter(l => 
        l.toLowerCase().includes('error') || 
        l.toLowerCase().includes('exception') ||
        l.toLowerCase().includes('failed')
    );

    return {
        lines,
        hasError: errorLines.length > 0,
        errorLines
    };
}
