package com.ideabase.ue.service

import com.intellij.openapi.Disposable
import com.intellij.openapi.application.ApplicationManager
import com.intellij.openapi.components.Service
import kotlinx.coroutines.*
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import java.io.File

/**
 * UE 实例状态
 */
enum class UEInstanceStatus {
    NOT_RUNNING,    // 未运行
    STARTING,       // 启动中
    RUNNING,        // 运行中
    STOPPING        // 停止中
}

/**
 * UE 实例信息
 */
data class UEInstanceInfo(
    val processId: Long?,
    val status: UEInstanceStatus,
    val projectPath: String?,
    val isEditor: Boolean,
    val startTime: Long? = null
)

/**
 * UE 项目配置
 */
data class UEProjectConfig(
    val projectPath: String,
    val enginePath: String,
    val projectName: String,
    val platform: String = "Win64",
    val configuration: String = "Development"
)

/**
 * UE Bridge 服务接口
 */
interface UEBridgeService : Disposable {
    
    /**
     * 当前 UE Editor 状态
     */
    val editorStatus: StateFlow<UEInstanceInfo>
    
    /**
     * 当前 Game 实例状态
     */
    val gameStatus: StateFlow<UEInstanceInfo>
    
    /**
     * 启动 UE Editor
     */
    suspend fun launchEditor(projectPath: String): Result<Unit>
    
    /**
     * 停止 UE Editor
     */
    suspend fun stopEditor(): Result<Unit>
    
    /**
     * 启动 Game (PIE 或 Standalone)
     */
    suspend fun launchGame(projectPath: String, standalone: Boolean = false): Result<Unit>
    
    /**
     * 停止 Game
     */
    suspend fun stopGame(): Result<Unit>
    
    /**
     * 构建项目
     */
    suspend fun buildProject(config: UEProjectConfig): Result<String>
    
    /**
     * 打包项目
     */
    suspend fun packageProject(config: UEProjectConfig, outputDir: String): Result<String>
    
    /**
     * 检测 UE 安装
     */
    fun detectUEInstallations(): List<String>
    
    /**
     * 获取远程控制客户端
     */
    fun getRemoteControl(): UERemoteControl
    
    companion object {
        fun getInstance(): UEBridgeService =
            ApplicationManager.getApplication().getService(UEBridgeService::class.java)
    }
}

/**
 * UE Bridge 服务实现
 */
@Service(Service.Level.APP)
class UEBridgeServiceImpl : UEBridgeService {
    
    private val scope = CoroutineScope(Dispatchers.Default + SupervisorJob())
    
    private val _editorStatus = MutableStateFlow(UEInstanceInfo(null, UEInstanceStatus.NOT_RUNNING, null, true))
    override val editorStatus: StateFlow<UEInstanceInfo> = _editorStatus.asStateFlow()
    
    private val _gameStatus = MutableStateFlow(UEInstanceInfo(null, UEInstanceStatus.NOT_RUNNING, null, false))
    override val gameStatus: StateFlow<UEInstanceInfo> = _gameStatus.asStateFlow()
    
    private var editorProcess: Process? = null
    private var gameProcess: Process? = null
    
    private val remoteControl = UERemoteControlImpl()
    
    override suspend fun launchEditor(projectPath: String): Result<Unit> = withContext(Dispatchers.IO) {
        try {
            _editorStatus.value = UEInstanceInfo(null, UEInstanceStatus.STARTING, projectPath, true)
            
            val enginePath = detectUEInstallations().firstOrNull()
                ?: return@withContext Result.failure(Exception("未找到 Unreal Engine 安装"))
            
            val editorExecutable = getEditorExecutable(enginePath)
            
            val processBuilder = ProcessBuilder(
                editorExecutable,
                projectPath
            )
            
            editorProcess = processBuilder.start()
            
            _editorStatus.value = UEInstanceInfo(
                editorProcess?.pid(),
                UEInstanceStatus.RUNNING,
                projectPath,
                true,
                System.currentTimeMillis()
            )
            
            // 监控进程状态
            scope.launch {
                editorProcess?.waitFor()
                _editorStatus.value = UEInstanceInfo(null, UEInstanceStatus.NOT_RUNNING, null, true)
            }
            
            Result.success(Unit)
        } catch (e: Exception) {
            _editorStatus.value = UEInstanceInfo(null, UEInstanceStatus.NOT_RUNNING, null, true)
            Result.failure(e)
        }
    }
    
    override suspend fun stopEditor(): Result<Unit> = withContext(Dispatchers.IO) {
        try {
            _editorStatus.value = _editorStatus.value.copy(status = UEInstanceStatus.STOPPING)
            
            editorProcess?.destroy()
            editorProcess?.waitFor()
            editorProcess = null
            
            _editorStatus.value = UEInstanceInfo(null, UEInstanceStatus.NOT_RUNNING, null, true)
            
            Result.success(Unit)
        } catch (e: Exception) {
            Result.failure(e)
        }
    }
    
    override suspend fun launchGame(projectPath: String, standalone: Boolean): Result<Unit> = withContext(Dispatchers.IO) {
        try {
            _gameStatus.value = UEInstanceInfo(null, UEInstanceStatus.STARTING, projectPath, false)
            
            if (standalone) {
                // Standalone 模式
                val enginePath = detectUEInstallations().firstOrNull()
                    ?: return@withContext Result.failure(Exception("未找到 Unreal Engine 安装"))
                
                val gameExecutable = getGameExecutable(enginePath)
                
                val processBuilder = ProcessBuilder(
                    gameExecutable,
                    projectPath,
                    "-game"
                )
                
                gameProcess = processBuilder.start()
            } else {
                // PIE 模式 - 通过 Remote Control 启动
                remoteControl.executeCommand("ke * py BeginPIE")
            }
            
            _gameStatus.value = UEInstanceInfo(
                gameProcess?.pid(),
                UEInstanceStatus.RUNNING,
                projectPath,
                false,
                System.currentTimeMillis()
            )
            
            Result.success(Unit)
        } catch (e: Exception) {
            _gameStatus.value = UEInstanceInfo(null, UEInstanceStatus.NOT_RUNNING, null, false)
            Result.failure(e)
        }
    }
    
    override suspend fun stopGame(): Result<Unit> = withContext(Dispatchers.IO) {
        try {
            _gameStatus.value = _gameStatus.value.copy(status = UEInstanceStatus.STOPPING)
            
            // 尝试通过 Remote Control 停止
            remoteControl.executeCommand("ke * py EndPIE")
            
            // 强制停止进程
            gameProcess?.destroy()
            gameProcess?.waitFor()
            gameProcess = null
            
            _gameStatus.value = UEInstanceInfo(null, UEInstanceStatus.NOT_RUNNING, null, false)
            
            Result.success(Unit)
        } catch (e: Exception) {
            Result.failure(e)
        }
    }
    
    override suspend fun buildProject(config: UEProjectConfig): Result<String> = withContext(Dispatchers.IO) {
        try {
            val uatPath = getUATPath(config.enginePath)
            
            val command = listOf(
                uatPath,
                "BuildCookRun",
                "-project=${config.projectPath}",
                "-noP4",
                "-platform=${config.platform}",
                "-clientconfig=${config.configuration}",
                "-cook",
                "-build",
                "-stage",
                "-pak"
            )
            
            val process = ProcessBuilder(command)
                .redirectErrorStream(true)
                .start()
            
            val output = process.inputStream.bufferedReader().readText()
            val exitCode = process.waitFor()
            
            if (exitCode == 0) {
                Result.success(output)
            } else {
                Result.failure(Exception("构建失败: $output"))
            }
        } catch (e: Exception) {
            Result.failure(e)
        }
    }
    
    override suspend fun packageProject(config: UEProjectConfig, outputDir: String): Result<String> = withContext(Dispatchers.IO) {
        try {
            val uatPath = getUATPath(config.enginePath)
            
            val command = listOf(
                uatPath,
                "BuildCookRun",
                "-project=${config.projectPath}",
                "-noP4",
                "-platform=${config.platform}",
                "-clientconfig=${config.configuration}",
                "-cook",
                "-build",
                "-stage",
                "-pak",
                "-package",
                "-archive",
                "-archivedirectory=$outputDir"
            )
            
            val process = ProcessBuilder(command)
                .redirectErrorStream(true)
                .start()
            
            val output = process.inputStream.bufferedReader().readText()
            val exitCode = process.waitFor()
            
            if (exitCode == 0) {
                Result.success(output)
            } else {
                Result.failure(Exception("打包失败: $output"))
            }
        } catch (e: Exception) {
            Result.failure(e)
        }
    }
    
    override fun detectUEInstallations(): List<String> {
        val installations = mutableListOf<String>()
        
        // macOS 常见路径
        val macPaths = listOf(
            "/Users/Shared/Epic Games/UE_5.4",
            "/Users/Shared/Epic Games/UE_5.3",
            "/Users/Shared/Epic Games/UE_5.2",
            "/Users/Shared/Epic Games/UE_5.1",
            "/Users/Shared/Epic Games/UE_5.0",
            System.getProperty("user.home") + "/UnrealEngine"
        )
        
        // Windows 常见路径
        val winPaths = listOf(
            "C:/Program Files/Epic Games/UE_5.4",
            "C:/Program Files/Epic Games/UE_5.3",
            "C:/Program Files/Epic Games/UE_5.2",
            "D:/Epic Games/UE_5.4",
            "D:/Epic Games/UE_5.3"
        )
        
        val paths = if (System.getProperty("os.name").lowercase().contains("mac")) {
            macPaths
        } else {
            winPaths
        }
        
        paths.forEach { path ->
            if (File(path).exists()) {
                installations.add(path)
            }
        }
        
        return installations
    }
    
    override fun getRemoteControl(): UERemoteControl = remoteControl
    
    override fun dispose() {
        scope.cancel()
        editorProcess?.destroy()
        gameProcess?.destroy()
    }
    
    private fun getEditorExecutable(enginePath: String): String {
        return if (System.getProperty("os.name").lowercase().contains("mac")) {
            "$enginePath/Engine/Binaries/Mac/UnrealEditor.app/Contents/MacOS/UnrealEditor"
        } else {
            "$enginePath/Engine/Binaries/Win64/UnrealEditor.exe"
        }
    }
    
    private fun getGameExecutable(enginePath: String): String {
        return if (System.getProperty("os.name").lowercase().contains("mac")) {
            "$enginePath/Engine/Binaries/Mac/UnrealEditor.app/Contents/MacOS/UnrealEditor"
        } else {
            "$enginePath/Engine/Binaries/Win64/UnrealEditor-Cmd.exe"
        }
    }
    
    private fun getUATPath(enginePath: String): String {
        return if (System.getProperty("os.name").lowercase().contains("mac")) {
            "$enginePath/Engine/Build/BatchFiles/RunUAT.sh"
        } else {
            "$enginePath/Engine/Build/BatchFiles/RunUAT.bat"
        }
    }
}
