// Copyright Zho IDE. All Rights Reserved.

using UnrealBuildTool;
using System.Collections.Generic;

public class ZhoClientEditorTarget : TargetRules
{
	public ZhoClientEditorTarget(TargetInfo Target) : base(Target)
	{
		Type = TargetType.Editor;
		DefaultBuildSettings = BuildSettingsVersion.V4;
		IncludeOrderVersion = EngineIncludeOrderVersion.Unreal5_3;
		ExtraModuleNames.Add("ZhoClient");
	}
}
