// Copyright Zho IDE. All Rights Reserved.

#include "ZhoStatusWidget.h"
#include "ZhoClient.h"
#include "Components/TextBlock.h"
#include "Components/VerticalBoxSlot.h"

void UZhoStatusWidget::NativeConstruct()
{
	Super::NativeConstruct();
	
	RefreshInterval = 1.0f;
	TimeSinceLastRefresh = 0.0f;
	
	// 初始显示
	if (ConnectionStatusText)
	{
		ConnectionStatusText->SetText(FText::FromString(TEXT("未连接")));
	}
	if (DeviceCountText)
	{
		DeviceCountText->SetText(FText::FromString(TEXT("设备: 0")));
	}
}

void UZhoStatusWidget::NativeTick(const FGeometry& MyGeometry, float InDeltaTime)
{
	Super::NativeTick(MyGeometry, InDeltaTime);
	
	TimeSinceLastRefresh += InDeltaTime;
	if (TimeSinceLastRefresh >= RefreshInterval)
	{
		TimeSinceLastRefresh = 0.0f;
		RefreshDisplay();
	}
}

void UZhoStatusWidget::SetDataManager(UZhoDataManager* InDataManager)
{
	DataManager = InDataManager;
	RefreshDisplay();
}

void UZhoStatusWidget::RefreshDisplay()
{
	UpdateConnectionStatus();
	UpdateDeviceList();
}

void UZhoStatusWidget::UpdateConnectionStatus()
{
	if (!ConnectionStatusText) return;
	
	// TODO: 从 DataManager 获取实际连接状态
	bool bConnected = DataManager != nullptr;
	
	if (bConnected)
	{
		ConnectionStatusText->SetText(FText::FromString(TEXT("已连接")));
		ConnectionStatusText->SetColorAndOpacity(FSlateColor(FLinearColor::Green));
		
		if (StatusIndicator)
		{
			StatusIndicator->SetBrushColor(FLinearColor::Green);
		}
	}
	else
	{
		ConnectionStatusText->SetText(FText::FromString(TEXT("未连接")));
		ConnectionStatusText->SetColorAndOpacity(FSlateColor(FLinearColor::Red));
		
		if (StatusIndicator)
		{
			StatusIndicator->SetBrushColor(FLinearColor::Red);
		}
	}
}

void UZhoStatusWidget::UpdateDeviceList()
{
	if (!DeviceListBox || !DataManager) return;
	
	// 清空列表
	DeviceListBox->ClearChildren();
	
	// 获取设备
	TArray<FDeviceState> Devices = DataManager->GetAllDevices();
	
	// 更新数量
	if (DeviceCountText)
	{
		DeviceCountText->SetText(FText::FromString(
			FString::Printf(TEXT("设备: %d"), Devices.Num())
		));
	}
	
	// 添加设备条目
	for (const FDeviceState& State : Devices)
	{
		UTextBlock* Entry = CreateDeviceEntry(State);
		if (Entry)
		{
			DeviceListBox->AddChildToVerticalBox(Entry);
		}
	}
}

UTextBlock* UZhoStatusWidget::CreateDeviceEntry(const FDeviceState& State)
{
	UTextBlock* TextBlock = NewObject<UTextBlock>(this);
	if (!TextBlock) return nullptr;
	
	// 格式化显示
	FString StatusIcon = State.Status == TEXT("online") ? TEXT("●") : TEXT("○");
	FString DisplayText = FString::Printf(
		TEXT("%s %s (%s) - [%.0f, %.0f, %.0f]"),
		*StatusIcon,
		*State.DeviceId,
		*State.DeviceType,
		State.Position.X / 100.0f,  // 转回米
		State.Position.Y / 100.0f,
		State.Position.Z / 100.0f
	);
	
	TextBlock->SetText(FText::FromString(DisplayText));
	
	// 根据状态设置颜色
	if (State.Status == TEXT("online"))
	{
		TextBlock->SetColorAndOpacity(FSlateColor(FLinearColor::Green));
	}
	else
	{
		TextBlock->SetColorAndOpacity(FSlateColor(FLinearColor::Gray));
	}
	
	return TextBlock;
}
