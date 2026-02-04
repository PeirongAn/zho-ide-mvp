// Copyright Zho IDE. All Rights Reserved.

using UnrealBuildTool;
using System.Collections.Generic;

public class ZhoClientTarget : TargetRules
{
	public ZhoClientTarget(TargetInfo Target) : base(Target)
	{
		Type = TargetType.Game;
		DefaultBuildSettings = BuildSettingsVersion.V4;
		IncludeOrderVersion = EngineIncludeOrderVersion.Unreal5_3;
		ExtraModuleNames.Add("ZhoClient");
	}
}
