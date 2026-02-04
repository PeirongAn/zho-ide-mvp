// Copyright Zho IDE. All Rights Reserved.

#pragma once

#include "CoreMinimal.h"
#include "GameFramework/HUD.h"
#include "ZhoStatusWidget.h"
#include "ZhoHUD.generated.h"

/**
 * Zho HUD - 管理 UI Widgets
 */
UCLASS()
class ZHOCLIENT_API AZhoHUD : public AHUD
{
	GENERATED_BODY()

public:
	AZhoHUD();

	virtual void BeginPlay() override;

	/** 状态面板 Widget 类 */
	UPROPERTY(EditDefaultsOnly, Category = "Zho")
	TSubclassOf<UZhoStatusWidget> StatusWidgetClass;

	/** 获取状态 Widget */
	UFUNCTION(BlueprintPure, Category = "Zho")
	UZhoStatusWidget* GetStatusWidget() const { return StatusWidget; }

	/** 显示/隐藏状态面板 */
	UFUNCTION(BlueprintCallable, Category = "Zho")
	void ToggleStatusPanel();

	/** 设置数据管理器 */
	UFUNCTION(BlueprintCallable, Category = "Zho")
	void SetDataManager(UZhoDataManager* InDataManager);

protected:
	UPROPERTY()
	UZhoStatusWidget* StatusWidget;
};
