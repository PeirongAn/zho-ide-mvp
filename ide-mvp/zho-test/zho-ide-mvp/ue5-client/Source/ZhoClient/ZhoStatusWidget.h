// Copyright Zho IDE. All Rights Reserved.

#pragma once

#include "CoreMinimal.h"
#include "Blueprint/UserWidget.h"
#include "Components/TextBlock.h"
#include "Components/VerticalBox.h"
#include "Components/Border.h"
#include "ZhoDataManager.h"
#include "ZhoStatusWidget.generated.h"

/**
 * 状态面板 Widget - 显示连接状态和设备信息
 */
UCLASS()
class ZHOCLIENT_API UZhoStatusWidget : public UUserWidget
{
	GENERATED_BODY()

public:
	/** 设置数据管理器 */
	UFUNCTION(BlueprintCallable, Category = "Zho")
	void SetDataManager(UZhoDataManager* InDataManager);

	/** 刷新显示 */
	UFUNCTION(BlueprintCallable, Category = "Zho")
	void RefreshDisplay();

protected:
	virtual void NativeConstruct() override;
	virtual void NativeTick(const FGeometry& MyGeometry, float InDeltaTime) override;

	/** 连接状态文本 */
	UPROPERTY(BlueprintReadOnly, meta = (BindWidget), Category = "Zho")
	UTextBlock* ConnectionStatusText;

	/** 设备数量文本 */
	UPROPERTY(BlueprintReadOnly, meta = (BindWidget), Category = "Zho")
	UTextBlock* DeviceCountText;

	/** 设备列表容器 */
	UPROPERTY(BlueprintReadOnly, meta = (BindWidget), Category = "Zho")
	UVerticalBox* DeviceListBox;

	/** 状态指示器 */
	UPROPERTY(BlueprintReadOnly, meta = (BindWidgetOptional), Category = "Zho")
	UBorder* StatusIndicator;

	/** 刷新间隔 */
	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Zho")
	float RefreshInterval;

private:
	UPROPERTY()
	UZhoDataManager* DataManager;

	float TimeSinceLastRefresh;
	
	void UpdateConnectionStatus();
	void UpdateDeviceList();
	UTextBlock* CreateDeviceEntry(const FDeviceState& State);
};
