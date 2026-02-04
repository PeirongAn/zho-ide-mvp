package com.ideabase.ue.service

import com.intellij.openapi.Disposable
import com.intellij.openapi.components.Service
import com.intellij.openapi.project.Project
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow

/**
 * 项目级 UE 服务接口
 */
interface UEProjectService : Disposable {
    
    /**
     * 当前项目关联的 UE 项目路径
     */
    val ueProjectPath: StateFlow<String?>
    
    /**
     * 设置关联的 UE 项目
     */
    fun setUEProject(path: String?)
    
    /**
     * 获取项目的 UE 构建配置
     */
    fun getBuildConfig(): UEProjectConfig?
    
    /**
     * 保存构建配置
     */
    fun saveBuildConfig(config: UEProjectConfig)
    
    companion object {
        fun getInstance(project: Project): UEProjectService =
            project.getService(UEProjectService::class.java)
    }
}

/**
 * 项目级 UE 服务实现
 */
@Service(Service.Level.PROJECT)
class UEProjectServiceImpl(private val project: Project) : UEProjectService {
    
    private val _ueProjectPath = MutableStateFlow<String?>(null)
    override val ueProjectPath: StateFlow<String?> = _ueProjectPath.asStateFlow()
    
    private var buildConfig: UEProjectConfig? = null
    
    override fun setUEProject(path: String?) {
        _ueProjectPath.value = path
    }
    
    override fun getBuildConfig(): UEProjectConfig? {
        return buildConfig ?: ueProjectPath.value?.let { path ->
            val enginePath = UEBridgeService.getInstance().detectUEInstallations().firstOrNull()
            if (enginePath != null) {
                UEProjectConfig(
                    projectPath = path,
                    enginePath = enginePath,
                    projectName = java.io.File(path).nameWithoutExtension
                )
            } else null
        }
    }
    
    override fun saveBuildConfig(config: UEProjectConfig) {
        buildConfig = config
    }
    
    override fun dispose() {
        // 清理资源
    }
}
